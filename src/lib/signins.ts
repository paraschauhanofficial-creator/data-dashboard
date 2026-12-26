import { getPresence, getSources, readJson, writeJson, type SourceState } from "@/lib/synchub-store";
import { getJobs } from "@/lib/teams-create-store";

// Which of the sites SyncHub works in are signed out, for the SyncHub page.
//
// Worked out from what SyncHub already reports, with no extra calls:
//  - its check-in: whether the Tijori / IVION / Teams tab is on a sign-in page;
//  - each job's last result ("Sign in to IVION", "Read OK", ...);
//  - the Teams creator profile's own check (signin-creator.json, see
//    /api/teams-create) and its last team.
// The newest piece of evidence for each site wins.

export type SignInState = "in" | "out" | "unknown" | "off";
export type SignInRow = {
  id: "tijori" | "ivion" | "teams" | "sharepoint" | "creator" | "acc";
  name: string;
  uses: string;
  url: string;
  state: SignInState;
  why: string;
  at?: string;
};
export type SignIns = { rows: SignInRow[]; out: string[]; lastSeen?: string; stale: boolean };

type Evidence = { at: number; state: SignInState; why: string };
type Job = { at: string; ok: boolean; note?: string };

const CREATOR_FILE = "signin-creator.json";
type CreatorCheck = { at: string; state: SourceState };

const SIGN_IN = /sign in|signed in|not signed|log ?in/i;
const STALE_MS = 3 * 3600_000; // no check-in for this long: the states may be old

const JOB_LABEL: Record<string, string> = {
  tijoriNew: "New-projects read",
  tijoriFull: "Full Tijori read",
  tracker: "Time tracker read",
  teamsList: "Teams list read",
  ivion: "IVION read",
  mom: "MOM",
  acc: "ACC read",
  accUpload: "ACC upload",
};

// The sites each job needs, and which one a sign-in failure points at.
function jobEvidence(id: string, j: Job): Partial<Record<SignInRow["id"], Evidence>> {
  const at = Date.parse(j.at) || 0;
  const label = JOB_LABEL[id];
  if (!label || !at) return {};
  const note = j.note || "";
  if (!j.ok) {
    if (!SIGN_IN.test(note)) return {}; // failed for another reason: says nothing about sign-in
    const why = `${label} stopped: "${note}"`;
    const out: Evidence = { at, state: "out", why };
    if (/tijori/i.test(note)) return { tijori: out };
    if (/ivion|navvis/i.test(note)) return { ivion: out };
    if (/\bacc\b|autodesk/i.test(note)) return { acc: out };
    if (/onedrive|sharepoint/i.test(note)) return { sharepoint: out };
    if (/teams|microsoft/i.test(note)) return id === "tracker" ? { sharepoint: out } : { teams: out };
    return {};
  }
  const ok: Evidence = { at, state: "in", why: `${label} OK` };
  switch (id) {
    case "tijoriNew":
    case "tijoriFull":
      return { tijori: ok };
    case "tracker":
      return { tijori: ok, sharepoint: ok };
    case "teamsList":
      return { teams: ok };
    case "ivion":
      return { ivion: ok };
    case "mom":
      return note === "Shared" ? { teams: ok, sharepoint: ok } : {};
    case "acc":
    case "accUpload":
      return { acc: ok };
  }
  return {};
}

const TAB_WHY: Record<string, { in: string; out: string; off: string }> = {
  tijori: { in: "Tijori tab is signed in", out: "Tijori tab is on its sign-in page", off: "Turned off on this page" },
  ivion: { in: "IVION tab is signed in", out: "IVION tab is on its sign-in page", off: "Turned off on this page" },
  teams: { in: "Teams tab is signed in", out: "Teams tab is on the Microsoft sign-in page", off: "Turned off on this page" },
};

export async function getSignIns(): Promise<SignIns> {
  const [presence, jobs, sources, creator, teamJobs, accRead, accStore] = await Promise.all([
    getPresence(),
    readJson<Record<string, Job>>("synchub-jobs.json", {}),
    getSources().catch(() => []),
    readJson<CreatorCheck | null>(CREATOR_FILE, null),
    getJobs().catch(() => []),
    readJson<{ readAt?: string | null }>("acc-structure.json", {}),
    readJson<{ uploads?: Record<string, { state?: string; at?: string }> }>("acc-uploads.json", {}),
  ]);
  const urlOf = (kind: string, fallback: string) => sources.find((s) => s.kind === kind)?.url || fallback;

  const ev: Record<SignInRow["id"], Evidence[]> = { tijori: [], ivion: [], teams: [], sharepoint: [], creator: [], acc: [] };

  // The check-in: tab states, as of the last check-in.
  const seen = Date.parse(presence.lastSeen || "") || 0;
  const tabKind: Record<string, SignInRow["id"]> = { tijori: "tijori", navvis: "ivion", teams: "teams" };
  for (const [kind, id] of Object.entries(tabKind)) {
    const s = presence.sources?.[kind];
    if (!seen || !s || s === "unknown") continue;
    ev[id].push({ at: seen, state: s, why: TAB_WHY[id][s] });
  }

  // Jobs' last results.
  for (const [id, j] of Object.entries(jobs)) {
    for (const [site, e] of Object.entries(jobEvidence(id, j))) if (e) ev[site as SignInRow["id"]].push(e);
  }

  // ACC: what actually reached the dashboard proves the sign-in worked then
  // (a Chrome without ACC may report a failure; the one with ACC wins by time).
  const readAt = Date.parse(accRead.readAt || "") || 0;
  if (readAt) ev.acc.push({ at: readAt, state: "in", why: "ACC read OK" });
  const lastUp = Math.max(0, ...Object.values(accStore.uploads || {}).filter((u) => u.state === "verified" || u.state === "uploading").map((u) => Date.parse(u.at || "") || 0));
  if (lastUp) ev.acc.push({ at: lastUp, state: "in", why: "ACC upload OK" });

  // The Teams creator profile: its own check, and its last team.
  if (creator && creator.state !== "unknown") {
    const at = Date.parse(creator.at) || 0;
    if (at) ev.creator.push({ at, state: creator.state, why: creator.state === "out" ? "Teams is on the Microsoft sign-in page in that profile" : creator.state === "in" ? "Teams is signed in in that profile" : "Turned off" });
  }
  for (const j of teamJobs) {
    const at = Date.parse(j.updatedAt || "") || 0;
    if (!at) continue;
    const err = j.result?.error || "";
    if (j.status === "failed" && SIGN_IN.test(err)) ev.creator.push({ at, state: "out", why: `Team ${j.no || j.teamName} stopped: "${err.slice(0, 90)}"` });
    else if (j.status === "done" || j.status === "channels" || j.status === "adding") ev.creator.push({ at, state: "in", why: `Team ${j.no || j.teamName} created` });
  }

  const pick = (list: Evidence[]): Evidence | null =>
    list.reduce<Evidence | null>((best, e) => (!best || e.at > best.at || (e.at === best.at && e.state === "out") ? e : best), null);

  const base: Omit<SignInRow, "state" | "why" | "at">[] = [
    { id: "tijori", name: "Tijori", uses: "Projects, Production Tracker", url: urlOf("tijori", "https://tijori.cerqa.cloud/projects") },
    { id: "ivion", name: "IVION", uses: "Datasets, processing", url: urlOf("navvis", "https://bimstream.iv.navvis.com/") },
    { id: "teams", name: "Microsoft Teams", uses: "Reports, MOM, channels", url: "https://teams.cloud.microsoft" },
    { id: "sharepoint", name: "SharePoint / OneDrive", uses: "Time trackers, MOM file", url: urlOf("trackers", "https://bimstream0.sharepoint.com") },
    { id: "creator", name: "Teams creator profile", uses: "Makes new teams", url: "https://teams.cloud.microsoft" },
    { id: "acc", name: "Autodesk ACC", uses: "Backup folders and uploads", url: "https://acc.autodesk.com/projects" },
  ];
  const rows: SignInRow[] = base.map((b) => {
    const e = pick(ev[b.id]);
    if (!e) {
      return { ...b, state: "unknown", why: b.id === "creator" ? "Checked when that Chrome profile next looks for work" : "Checked at SyncHub's next read" };
    }
    return { ...b, state: e.state, why: e.why, at: new Date(e.at).toISOString() };
  });
  // Signed-out sites first, then the rest in their usual order.
  rows.sort((a, b) => Number(b.state === "out") - Number(a.state === "out"));

  return {
    rows,
    out: rows.filter((r) => r.state === "out").map((r) => r.name),
    lastSeen: presence.lastSeen,
    stale: !seen || Date.now() - seen > STALE_MS,
  };
}

// The Teams creator profile reports whether its Teams tab is signed in, with
// its usual "anything waiting?" call. Written only when it changes (or hourly,
// so the time stays honest).
export async function noteCreatorSignIn(state: string | null) {
  if (state !== "in" && state !== "out" && state !== "off") return;
  const prev = await readJson<CreatorCheck | null>(CREATOR_FILE, null);
  if (prev && prev.state === state && Date.now() - (Date.parse(prev.at) || 0) < 3600_000) return;
  await writeJson(CREATOR_FILE, { at: new Date().toISOString(), state });
}
