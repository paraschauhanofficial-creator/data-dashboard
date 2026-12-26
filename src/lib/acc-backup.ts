import { readJson, writeJson } from "@/lib/synchub-store";
import { getTijoriStore } from "@/lib/timetracking";
import { driveFilesByProject, driveRootsSummary } from "@/lib/data-overview";
import {
  KINDS,
  type AccFolder,
  type BackupRun,
  type AccProject,
  type AccStructure,
  type Ask,
  type BackupPlan,
  type FileState,
  type Kind,
  type Learned,
  type PlanFile,
  type PlanGroup,
  type PlanProject,
  type TestUpload,
  type Upload,
} from "@/lib/acc-backup-types";

// ACC backup: what goes where (the plan), what to ask, what was uploaded.
// Files: acc-backup.json (learned answers, the upload record, start/pause),
// acc-structure.json (what SyncHub read on ACC), acc-e57.json (the E57 folder,
// read in the browser: names, sizes, dates only).
const FILE = "acc-backup.json";
const STRUCT = "acc-structure.json";
const E57 = "acc-e57.json";

// Two files, so SyncHub's reports during an upload and your answers on the
// page can never overwrite each other: acc-backup.json is written by your
// answers, acc-uploads.json by the uploads.
const UPS = "acc-uploads.json";
type Main = { learned: Learned; run: BackupRun; readFirst: string[]; uploads?: Record<string, Upload>; test?: TestUpload | null };
type Ups = { uploads: Record<string, Upload>; test: TestUpload | null };
type E57Store = { readAt: string | null; folder: string | null; files: { p: string; n: string; s: number; m: number }[] };

const emptyLearned = (): Learned => ({ clients: {}, folders: {}, create: {}, subs: {}, kinds: {}, e57: {}, subFolders: {} });
async function getMain(): Promise<Main> {
  const s = await readJson<Partial<Omit<Main, "run">> & { run?: Partial<BackupRun> & { only?: string } }>(FILE, {});
  const r = s.run || {};
  // Before the queue there was one "only this project".
  const run: BackupRun = r.only ? { on: false, by: r.by, at: r.at, queue: r.on ? [r.only] : [] } : { on: !!r.on, by: r.by, at: r.at, queue: r.queue || [] };
  return { ...s, learned: { ...emptyLearned(), ...(s.learned || {}) }, run, readFirst: s.readFirst || [] };
}
const saveMain = (s: Main) => writeJson(FILE, s);
async function getUps(): Promise<Ups> {
  const u = await readJson<Partial<Ups> | null>(UPS, null);
  if (u?.uploads) return { uploads: u.uploads, test: u.test || null };
  const m = await readJson<Partial<Main>>(FILE, {}); // kept in the first file before
  return { uploads: m.uploads || {}, test: m.test || null };
}
const saveUps = (u: Ups) => writeJson(UPS, u);

// Is there anything to do? (SyncHub asks every few minutes: cheap, no plan.)
export async function getRun() {
  const [m, u] = await Promise.all([getMain(), getUps()]);
  return { run: m.run, test: u.test?.state === "queued" };
}
// What is uploading now (an open page asks while something uploads: two small
// files, not the whole plan).
export async function getNow() {
  const u = await getUps();
  return Object.entries(u.uploads)
    .filter(([, x]) => x.state === "uploading" && Date.now() - (Date.parse(x.at) || 0) < 20 * 60000)
    .map(([key, x]) => ({ key, no: x.no, note: x.note, at: x.at }));
}
// SyncHub has been through a project you asked for by hand.
export async function queueDone(no: string) {
  const m = await getMain();
  if (!m.run.queue.includes(no)) return;
  m.run = { ...m.run, queue: m.run.queue.filter((x) => x !== no) };
  await saveMain(m);
}

const norm = (v: string) => (v || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
const clientKey = (c: string) => norm(c.replace(/,?\s*(llc|inc|ltd|llp|pc|pllc|corp(oration)?|co)\.?$/i, ""));
const numOf = (folder: string) => (folder.match(/^\d{4}\s*BS_\s*(\d{3,4})(?:[.\-](\d{1,3}))?[_\s-]/i) || [])[1] || null;
// JPMC / Chase bank projects live in OTJ 2025 (Active › Chase Banks, Chase Bank- Close out Survey).
const JPMC_ACC = "OTJ 2025";
// The folders made inside every project folder (never a site folder).
const STANDARD = /^(incoming|milestones|wip|shared|sharing|point\s*cloud|aerial|vlx|mlx|rtc|revo|e57)$/i;
// JPMC / Chase projects (OTJ's or Gensler's): OTJ 2025 is looked at first.
const isJpmc = (name: string, client: string) => /\bjpmc\b|chase/i.test(`${name} ${client}`);
const isOtj = (client: string) => /\botj\b/i.test(client);
const subNoOf = (folder: string) => (folder.match(/^(\d{3,4}-\d{1,3})[_\s-]/) || [])[1] || null;
// A sub-project's folder on ACC: by its number ("769-1_FL12- Apopka"), else,
// for folders still numbered "769-xx_…", by its site code ("NC08") when
// exactly one folder has it.
const siteCodeOf = (name: string) => (name.match(/(?:^|[^A-Za-z0-9])([A-Z]{2}\d{2}[A-Z]?)(?![A-Za-z0-9])/) || [])[1] || null;
function subFolderOf(subs: AccFolder[] | undefined, sub: string, subName: string): AccFolder | null {
  if (!subs?.length) return null;
  const byNo = subs.find((s) => subNoOf(s.name) === sub);
  if (byNo) return byNo;
  const code = siteCodeOf(subName);
  if (!code) return null;
  const hits = subs.filter((s) => !subNoOf(s.name) && siteCodeOf(s.name) === code);
  return hits.length === 1 ? hits[0] : null;
}
const nameAfterNo = (folder: string) => folder.replace(/^\d{4}\s*BS_\s*\d{3,4}(?:[.\-]\d{1,3})?[_\s-]+/i, "").replace(/^\d{3,4}-\d{1,3}[_\s-]+/, "");
const accBase = (p: string) => p.replace(/ · .*$/, "").replace(/\s*\b(19|20)\d{2}\b\s*$/, "").trim(); // "Gensler 2025" → "Gensler"
const accYear = (p: string) => Number((p.replace(/ · .*$/, "").match(/\b((?:19|20)\d{2})\b\s*$/) || [])[1] || 0);
const sameName = (a: string, b: string) => {
  const x = norm(a);
  const y = norm(b);
  return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 6 && (x.includes(y) || y.includes(x))));
};
const kindOfSegment = (seg: string): Kind | null => {
  const s = seg.toLowerCase();
  for (const k of KINDS) if (s === k.toLowerCase() || s.startsWith(k.toLowerCase()) || new RegExp(`\\b${k}\\b`, "i").test(seg)) return k;
  return null;
};
const fileKey = (src: string, where: string, p: string, n: string, s: number) => `${src}|${where}|${p}|${n}|${s}`;

// ---- reading and answering ---------------------------------------------------

export async function getStructure(): Promise<AccStructure> {
  const s = await readJson<AccStructure>(STRUCT, { readAt: null, projects: [] });
  return s && Array.isArray(s.projects) ? { ...s, projects: uniqueNames(s.projects) } : { readAt: null, projects: [] };
}
// Some ACC projects have the same name (in two accounts, or twice in one).
// They are told apart everywhere: BIMstream's first one keeps its name, the
// others get their account or a number after it ("Harvard Business School · 2").
function uniqueNames(list: AccProject[]): AccProject[] {
  const seenUrl = new Set<string>();
  const one = list.filter((p) => !p.url || (!seenUrl.has(p.url) && !!seenUrl.add(p.url)));
  const by = new Map<string, AccProject[]>();
  for (const p of one) by.set(p.name, [...(by.get(p.name) || []), p]);
  const named = new Map<AccProject, string>();
  const used = new Set(by.keys());
  for (const [name, same] of by) {
    if (same.length < 2) continue;
    const ours = (p: AccProject) => (/bimstream/i.test(p.hub || "") ? 0 : 1);
    same.sort((a, b) => ours(a) - ours(b) || (a.url || "").localeCompare(b.url || ""));
    for (const p of same.slice(1)) {
      let n = p.hub && p.hub !== same[0].hub ? `${name} · ${p.hub}` : `${name} · 2`;
      for (let i = 2; used.has(n); i++) n = `${name} · ${i}`;
      used.add(n);
      named.set(p, n);
    }
  }
  return one.map((p) => (named.has(p) ? { ...p, name: named.get(p)! } : p));
}
// From SyncHub, in two steps: the list of all ACC projects ("projects"; it
// can be hundreds, so only their names), then the folders of the ACC projects
// that matter for the backup ("structure", partial: those projects only).
const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
export async function saveProjectList(body: unknown): Promise<string[]> {
  const b = body as { projects?: unknown };
  if (!Array.isArray(b?.projects)) throw new Error("No projects");
  const old = await getStructure();
  const was = new Map(old.projects.map((p) => [p.url || p.name, p]));
  const projects: AccProject[] = uniqueNames((b.projects as unknown[]).slice(0, 2000).map((p) => {
    const x = p as { name?: unknown; url?: unknown; hub?: unknown };
    const name = str(x.name, 200);
    const prev = was.get(str(x.url, 600)) || was.get(name);
    return { name, url: str(x.url, 600) || prev?.url, hub: str(x.hub, 120) || undefined, readAt: prev?.readAt, active: prev?.active || [] };
  }).filter((p) => p.name));
  await writeJson(STRUCT, { readAt: old.readAt, listedAt: new Date().toISOString(), projects });
  // By address (names can be the same); the names too, for an older SyncHub.
  const names = await accTargets();
  return [...names.flatMap((n) => projects.find((p) => p.name === n)?.url || []), ...names];
}

// The ACC projects to open and read: where each project with point clouds is
// (or could be): its confirmed or found folder's project, the client's
// projects by name or learned name, and those you picked from.
export async function accTargets(): Promise<string[]> {
  const plan = await buildPlan(true);
  const L = plan.learned;
  // Most certain first (the list is capped so a read stays short): where the
  // projects already are or were chosen, OTJ 2025 for JPMC, the folders to
  // pick from, then the two newest of each client's ACC projects.
  const first: string[] = [];
  const later: string[] = [];
  for (const p of plan.projects) {
    if (p.accProject) first.push(p.accProject);
    if (isJpmc(p.name, p.client)) first.push(JPMC_ACC);
  }
  for (const v of Object.values(L.folders)) if (v.accProject) first.push(v.accProject);
  for (const v of Object.values(L.create)) first.push(v.accProject);
  for (const a of plan.asks) {
    if (a.type === "same") first.push(a.accProject);
    if (a.type === "pick") a.choices.forEach((c) => first.push(c.accProject));
    if (a.type === "create") later.push(...a.choices.slice(0, 2));
  }
  return [...new Set([...first, ...later])].slice(0, 100);
}

export async function saveStructure(body: unknown) {
  const b = body as { projects?: unknown; partial?: unknown };
  if (!Array.isArray(b?.projects)) throw new Error("No projects");
  const files = (v: unknown) => (Array.isArray(v) ? v.slice(0, 2000).map((f) => ({ n: str((f as { n?: unknown }).n, 300), s: Number((f as { s?: unknown }).s) || 0 })) : []);
  const pc = (v: unknown) => {
    const o: Record<string, { n: string; s: number }[]> = {};
    if (v && typeof v === "object") for (const [k, f] of Object.entries(v as Record<string, unknown>)) if ([...KINDS, "E57", "Other"].includes(k)) o[k] = files(f);
    return o;
  };
  const folder = (f: unknown, depth: number): AccFolder => {
    const x = f as { name?: unknown; url?: unknown; parent?: unknown; pc?: unknown; subs?: unknown };
    return { name: str(x.name, 300), url: str(x.url, 600) || undefined, parent: str(x.parent, 200) || undefined, pc: x.pc ? pc(x.pc) : undefined, subs: depth < 1 && Array.isArray(x.subs) ? x.subs.slice(0, 200).map((s) => folder(s, depth + 1)) : undefined };
  };
  const now = new Date().toISOString();
  const read: AccProject[] = (b.projects as unknown[]).slice(0, 300).flatMap((p) => {
    const x = p as { name?: unknown; url?: unknown; active?: unknown; error?: unknown };
    if (x.error) return []; // not read this time: keep what was read before
    return [{ name: str(x.name, 200), url: str(x.url, 600) || undefined, readAt: now, active: Array.isArray(x.active) ? x.active.slice(0, 800).map((f) => folder(f, 0)) : [] }];
  });
  const old = await getStructure();
  let projects = read;
  if (b.partial) {
    const same = (a: AccProject, c: AccProject) => (a.url && c.url ? a.url === c.url : a.name === c.name);
    projects = old.projects.map((p) => {
      const r = read.find((x) => same(x, p));
      return r ? { ...p, readAt: r.readAt, active: r.active } : p;
    });
    for (const p of read) if (!old.projects.some((o) => same(o, p))) projects.push(p);
  }
  await writeJson(STRUCT, { readAt: now, listedAt: old.listedAt, projects });
  // Projects asked for by hand ("Read this ACC project") are done once read.
  const st = await getMain();
  if (st.readFirst.length) {
    const left = st.readFirst.filter((n) => !(b.projects as { name?: string }[]).some((p) => p?.name === n));
    if (left.length !== st.readFirst.length) await saveMain({ ...st, readFirst: left });
  }
}

// True when the list is different from the last read.
export async function saveE57(body: unknown): Promise<boolean> {
  const b = body as { folder?: unknown; files?: unknown };
  if (!Array.isArray(b?.files)) throw new Error("No files");
  const files = (b.files as { p?: unknown; n?: unknown; s?: unknown; m?: unknown }[])
    .slice(0, 5000)
    .map((f) => ({ p: String(f.p || "").slice(0, 300), n: String(f.n || "").slice(0, 300), s: Number(f.s) || 0, m: Number(f.m) || 0 }))
    .filter((f) => /\.e57$/i.test(f.n));
  const was = await readJson<E57Store>(E57, { readAt: null, folder: null, files: [] });
  const list = (x: E57Store["files"]) => x.map((f) => `${f.p}/${f.n}|${f.s}`).sort().join("\n");
  await writeJson(E57, { readAt: new Date().toISOString(), folder: String(b.folder || "").slice(0, 120) || null, files } satisfies E57Store);
  return !was.readAt || list(was.files) !== list(files);
}

export type Answer =
  | { action: "client"; client: string; acc: string } // Tijori client → ACC project base name
  | { action: "folder"; no: string; accProject: string; folder: string } // this ACC folder is the project's
  | { action: "notSame"; no: string } // the folder found by number is not this project
  | { action: "create"; no: string; accProject: string; folder: string } // create this folder
  | { action: "sub"; no: string; segment: string; sub: string }
  | { action: "kind"; no: string; segment: string; kind: Kind }
  | { action: "e57"; file: string; no: string }
  | { action: "place"; no: string; accProject: string; parent?: string; folder: string; create: boolean } // chosen by hand
  | { action: "subFolder"; no: string; place: string; kind?: string; name: string } // a group's sub-folder, chosen by hand ("" = back to automatic)
  | { action: "readAcc"; name: string } // read this ACC project's folders now
  | { action: "forget"; what: keyof Learned; key: string } // remove a learned answer
  | { action: "run"; on: boolean; only?: string | null };

export async function answer(a: Answer, by: string) {
  const s = await getMain();
  const at = new Date().toISOString();
  const L = s.learned;
  const t = (v: unknown, n = 300) => String(v ?? "").trim().slice(0, n);
  switch (a.action) {
    case "client":
      if (!t(a.client) || !t(a.acc)) throw new Error("Missing name");
      L.clients[clientKey(a.client)] = { acc: accBase(t(a.acc)), by, at };
      break;
    case "folder":
      L.folders[t(a.no, 20)] = { accProject: t(a.accProject), folder: t(a.folder), by, at };
      delete L.create[t(a.no, 20)];
      break;
    case "notSame":
      L.folders[t(a.no, 20)] = { accProject: "", folder: "", by, at }; // "" = not the one found: will ask to create
      break;
    case "create":
      L.create[t(a.no, 20)] = { accProject: t(a.accProject), folder: t(a.folder), by, at };
      break;
    case "sub":
      L.subs[`${t(a.no, 20)}|${t(a.segment)}`] = { sub: t(a.sub, 20), by, at };
      break;
    case "kind":
      if (![...KINDS, "E57"].includes(a.kind)) throw new Error("Unknown folder");
      L.kinds[`${t(a.no, 20)}|${t(a.segment)}`] = { kind: a.kind, by, at };
      break;
    case "place": {
      // You chose the place: an ACC project, optionally a grouping folder in
      // Active ("Chase Banks"), and an existing project folder or a new one.
      const no = t(a.no, 20);
      if (!t(a.accProject) || !t(a.folder)) throw new Error("Pick the ACC project and the folder");
      const v = { accProject: t(a.accProject), folder: t(a.folder), parent: t(a.parent) || undefined, by, at };
      if (a.create) {
        L.create[no] = v;
        delete L.folders[no];
      } else {
        L.folders[no] = v;
        delete L.create[no];
      }
      break;
    }
    case "subFolder": {
      // One group's files (place + scanner folder); a site / sub-project folder
      // inside the project folder, never one of the standard folders.
      const k = `${t(a.no, 20)}|${t(a.place)}|${t(a.kind, 10)}`;
      const name = t(a.name);
      if (name && STANDARD.test(name))
        throw new Error(`"${name}" is made by itself inside the folder: choose a site or sub-project folder, or "The project folder itself"`);
      delete L.subFolders[`${t(a.no, 20)}|${t(a.place)}`]; // the older choice for the whole place
      if (name) L.subFolders[k] = { name, by, at };
      else delete L.subFolders[k];
      break;
    }
    case "readAcc":
      if (!t(a.name)) throw new Error("Which ACC project?");
      s.readFirst = [...new Set([...(s.readFirst || []), t(a.name, 200)])].slice(-10);
      break;
    case "e57":
      L.e57[t(a.file)] = { no: t(a.no, 20), by, at };
      break;
    case "forget":
      if (L[a.what]) delete (L[a.what] as Record<string, unknown>)[a.key];
      break;
    case "run": {
      const only = t(a.only, 8).replace(/[^\d-]/g, "");
      // One project by hand: into (or out of) the queue. Without a project:
      // the automatic backup on, or everything off.
      if (only) s.run = { ...s.run, by, at, queue: a.on ? [...s.run.queue.filter((x) => x !== only), only] : s.run.queue.filter((x) => x !== only) };
      else s.run = a.on ? { ...s.run, on: true, by, at } : { on: false, by, at, queue: [] };
      break;
    }
    default:
      throw new Error("Unknown answer");
  }
  await saveMain(s);
}

// SyncHub's report on one file (step 2: the uploader).
// One report can hold several files (they go up together): one write.
export async function reportUpload(r: { key?: unknown; state?: unknown; no?: unknown; target?: unknown; note?: unknown; items?: unknown }) {
  const s = await getUps();
  const items = (Array.isArray(r.items) ? r.items.slice(0, 50) : [r]) as { key?: unknown; state?: unknown; note?: unknown }[];
  for (const x of items) {
    const key = String(x.key || "").slice(0, 900);
    const state = String(x.state || "");
    if (key && state === "stopped") {
      delete s.uploads[key]; // stopped by you: "To upload" again
      continue;
    }
    if (!key || !["queued", "uploading", "uploaded", "verified", "failed"].includes(state)) throw new Error("Bad report");
    s.uploads[key] = {
      state: state as Upload["state"],
      no: String(r.no || "").slice(0, 20),
      target: String(r.target || "").slice(0, 600),
      at: new Date().toISOString(),
      note: x.note && state !== "verified" ? String(x.note).slice(0, 300) : undefined,
      tries: state === "verified" ? undefined : (s.uploads[key]?.tries || 0) + (state === "failed" ? 1 : 0) || undefined,
    };
  }
  await saveUps(s);
}

// A test upload (from the page): one file into project › path, creating the
// folders named in `create` if they are missing. SyncHub reports how it went.
export async function startTest(t: { project?: unknown; path?: unknown; create?: unknown; file?: unknown }, by: string) {
  const f = t.file as Record<string, unknown> | undefined;
  const path = Array.isArray(t.path) ? t.path.map((x) => String(x).slice(0, 200)).filter(Boolean).slice(0, 10) : [];
  if (!t.project || !path.length || !f?.key || !f.n) throw new Error("Bad test");
  const s = await getUps();
  s.test = {
    project: String(t.project).slice(0, 200),
    path,
    create: Array.isArray(t.create) ? t.create.map((x) => String(x).slice(0, 200)).filter((x) => path.includes(x)) : [],
    file: { key: String(f.key).slice(0, 900), n: String(f.n).slice(0, 300), s: Number(f.s) || 0, src: f.src === "E57" ? "E57" : "T:", where: String(f.where || "").slice(0, 600), p: String(f.p || "").slice(0, 600) },
    state: "queued",
    by,
    at: new Date().toISOString(),
  };
  await saveUps(s);
}
export async function reportTest(r: { state?: unknown; note?: unknown }) {
  const s = await getUps();
  if (!s.test) return;
  const state = String(r.state || "");
  if (!["uploading", "verified", "failed"].includes(state)) throw new Error("Bad report");
  s.test = { ...s.test, state: state as TestUpload["state"], note: r.note ? String(r.note).slice(0, 300) : undefined, at: new Date().toISOString() };
  await saveUps(s);
}

// ---- the plan ------------------------------------------------------------------

// forTargets: work it out from the project list alone (before any folders are read).
export async function buildPlan(forTargets = false): Promise<BackupPlan> {
  const [tj, drive, acc, e57, store, ups] = await Promise.all([getTijoriStore(), driveFilesByProject(), getStructure(), readJson<E57Store>(E57, { readAt: null, folder: null, files: [] }), getMain(), getUps()]);
  const L = store.learned;
  const asks: Ask[] = [];
  const accRead = !!acc.readAt || (forTargets && acc.projects.length > 0);

  // Projects (Tijori): name, client, status; sub-projects by main number.
  const info = new Map<string, { no: string; name: string; client: string; status: string }>();
  for (const p of tj.projects) info.set(p.no, { no: p.no, name: p.name || "", client: p.client || "", status: p.status || "" });
  for (const r of [...tj.archiveRows, ...tj.rows]) {
    const x = info.get(r.no);
    info.set(r.no, { no: r.no, name: x?.name || r.name || "", client: x?.client || r.client || "", status: r.status || x?.status || "" });
  }
  const mainOf = (no: string) => no.split(/[-.]/)[0];
  const subsOf = new Map<string, { no: string; name: string }[]>();
  for (const p of info.values()) if (p.no.includes("-")) subsOf.set(mainOf(p.no), [...(subsOf.get(mainOf(p.no)) || []), { no: p.no, name: p.name }]);
  // Site codes of the sub-projects, from Tijori's names and from the
  // sub-project folders already on ACC ("769-8_FL08- Wilmington" → FL08 = 769-8).
  const codeSubs = new Map<string, Set<string>>();
  const addCode = (code: string | null, no: string) => {
    if (code) codeSubs.set(code, new Set([...(codeSubs.get(code) || []), no]));
  };
  for (const p of info.values()) if (p.no.includes("-")) addCode(siteCodeOf(p.name.toUpperCase()), p.no);
  for (const ap of acc.projects) for (const f of ap.active) for (const sf of f.subs || []) {
    const n = subNoOf(sf.name);
    if (n) addCode(siteCodeOf(sf.name.toUpperCase()), n);
  }
  // The one sub-project with this code (FL35a → FL35 if there is no FL35a), within `main` if given.
  const subByCode = (code: string | null, main?: string): string | null => {
    if (!code) return null;
    const pick = (c: string) => [...(codeSubs.get(c) || [])].filter((n) => !main || mainOf(n) === main);
    let hits = pick(code);
    if (!hits.length && /[A-Z]$/.test(code)) hits = pick(code.slice(0, -1));
    return hits.length === 1 ? hits[0] : null;
  };
  // Sub-project folders on ACC without a number yet, by site code.
  const codeFolders = new Map<string, { main: string; name: string }[]>();
  for (const ap of acc.projects) for (const f of ap.active) {
    const main = numOf(f.name);
    if (!main) continue;
    for (const sf of f.subs || []) {
      const c = siteCodeOf(sf.name.toUpperCase());
      if (c && !subNoOf(sf.name)) codeFolders.set(c, [...(codeFolders.get(c) || []), { main, name: sf.name }]);
    }
  }
  // Mains that use site codes at all (the portfolios, e.g. 769).
  const codeMains = new Set([...[...codeSubs.values()].flatMap((v) => [...v].map(mainOf)), ...[...codeFolders.values()].flat().map((x) => x.main)]);
  // Words of the active projects' names and clients ("salk" → P801).
  const STOP = new Set("vlx mlx rtc revo aerial e57 rcs ext int inter interior exterior roof partial stairs stair lab labs office offices officd floor flr level scan scans bldg building north south east west side eastside westside part full the and data point cloud clouds misc test room main annex garage basement mech site area plus suite street ave road drive project".split(" "));
  const wordsOf = (t: string) => t.toLowerCase().replace(/([a-z])(\d)|(\d)([a-z])/g, "$1$3 $2$4").split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !STOP.has(w));
  const projectWords = new Map<string, Set<string>>();
  for (const p of info.values()) {
    if (p.no.includes("-") || /deliver|complete|archiv|cancel/i.test(p.status)) continue;
    for (const w of new Set(wordsOf(`${p.name} ${p.client}`))) projectWords.set(w, new Set([...(projectWords.get(w) || []), p.no]));
  }
  // Where a file without a project number belongs, when it is certain:
  //  "p76940" → 769-40; a site code of one sub-project (or of one unnumbered
  //  ACC sub-project folder); a site code when only one portfolio uses codes;
  //  a word only one active project has in its name or client ("salk").
  const placeOf = (text: string, within?: string): { no: string; accSub?: string } | null => {
    const pm = text.match(/(?:^|[^a-z0-9])p(\d{3})(\d{1,2})?(?![0-9])/i);
    if (pm && !within) {
      if (pm[2] && info.has(`${pm[1]}-${pm[2]}`)) return { no: `${pm[1]}-${pm[2]}` };
      if (info.has(pm[1])) return { no: pm[1] };
    }
    const code = siteCodeOf(text.toUpperCase().replace(/_/g, " "));
    if (code) {
      const sub = subByCode(code, within);
      if (sub) return { no: sub };
      const fs = (codeFolders.get(code) || codeFolders.get(code.replace(/[A-Z]$/, "")) || []).filter((x) => !within || x.main === within);
      if (fs.length === 1) return { no: fs[0].main, accSub: fs[0].name };
      if (!within && codeMains.size === 1) return { no: [...codeMains][0] };
    }
    if (!within) {
      const hits = wordsOf(text).map((w) => projectWords.get(w)).filter((x): x is Set<string> => !!x && x.size === 1);
      const nos = new Set(hits.map((h) => [...h][0]));
      if (nos.size === 1) return { no: [...nos][0] };
    }
    return null;
  };

  // Files per main project: RCS from the drives, E57 from the E57 folder.
  // accSub: a sub-project folder that is on ACC but not numbered yet ("769-xx_NC08- Wilmington NC").
  type F = { src: "T:" | "E57"; where: string; p: string; n: string; s: number; kind: Kind | null; sub: string | null; accSub?: string | null; seg: string; from: string };
  const files = new Map<string, F[]>();
  type At = { main: string; sub: string | null; accSub: string | null; seg: string };
  const rcsByStem = new Map<string, At>();
  const rcsByCode = new Map<string, At[]>();
  const add = (main: string, f: F) => files.set(main, [...(files.get(main) || []), f]);
  for (const [k, parts] of drive) {
    const no = k.replace(/-/g, "-");
    const main = mainOf(no);
    for (const part of parts) {
      for (const f of part.files) {
        if (!/\.rcs$/i.test(f.n)) continue;
        const segs = (f.p || "").split("/").filter((x) => x && x !== "_"); // "_": the project folder itself
        // Scanner folder: a path folder named Aerial / VLX / …, or the file name.
        let kind: Kind | null = null;
        let seg = segs[segs.length - 1] || "";
        for (const sg of [...segs].reverse()) {
          const kd = kindOfSegment(sg);
          if (kd) {
            kind = kd;
            seg = sg;
            break;
          }
        }
        // …or a word of the file name ("vlx_FL12_ext.rcs", "FL12_RTC_01.rcs").
        if (!kind) kind = kindOfSegment(f.n.split(/[_\s]/)[0]) || KINDS.find((k) => f.n.replace(/\.rcs$/i, "").split(/[_\s.\-]+/).some((t) => t.toLowerCase() === k.toLowerCase())) || L.kinds[`${main}|${seg}`]?.kind || null;
        // Sub-project: the drive folder is the sub-project's, or a site folder names one.
        let sub: string | null = no.includes("-") ? no : null;
        const subs = subsOf.get(main) || [];
        let subSeg = "";
        if (!sub && subs.length) {
          // The site folder: the one nearest the file with a site code
          // ("Edge Inference Portfolio › FL08-Tallahassee › Aerial" → FL08-Tallahassee),
          // else the nearest folder that is not a scanner folder.
          const plain = segs.filter((sg) => !kindOfSegment(sg));
          const site = [...plain].reverse().find((sg) => siteCodeOf(sg.toUpperCase())) || plain[plain.length - 1] || "";
          subSeg = site;
          if (site) {
            const code = siteCodeOf(site.toUpperCase());
            const hits = subs.filter((s) => sameName(site, s.name) || site.includes(s.no) || (!!code && siteCodeOf(s.name.toUpperCase()) === code));
            if (hits.length === 1) sub = hits[0].no;
          }
          // The file's own name may carry the site code ("RI06-Cranston-RS.rcs"):
          // that decides it for this file, whatever folder it is in.
          if (!sub) sub = subByCode(siteCodeOf(f.n.toUpperCase().replace(/_/g, " ")), main);
          const learned = L.subs[`${main}|${site}`];
          if (!sub && learned) sub = learned.sub || null;
        }
        // An unnumbered sub-project folder on ACC with the file's site code.
        let accSub: string | null = null;
        if (!sub && (subsOf.get(main) || []).length) accSub = placeOf(`${f.p} ${f.n}`, main)?.accSub || null;
        // A site folder with a site code in a portfolio (769), not on ACC yet and
        // not numbered in Tijori: its own ACC folder, named the way the
        // unnumbered ones are ("769-xx_FL08-Tallahassee"), created with the basics.
        if (!sub && !accSub && subSeg && codeMains.has(main) && siteCodeOf(subSeg.toUpperCase()) && !L.subs[`${main}|${subSeg}`]) accSub = `${main}-xx_${subSeg}`;
        // For the E57 files: where this scan's RCS is (same name, or same site code).
        const at = { main, sub, accSub, seg: subSeg || seg };
        rcsByStem.set(f.n.replace(/\.rcs$/i, "").toLowerCase(), at);
        const rc = siteCodeOf(`${f.p} ${f.n}`.toUpperCase().replace(/_/g, " "));
        if (rc) rcsByCode.set(rc, [...(rcsByCode.get(rc) || []), at]);
        add(main, { src: "T:", where: `${part.root}:${part.folder}`, p: f.p, n: f.n, s: f.s, kind, sub, accSub, seg: subSeg || seg, from: `${part.root} › ${part.folder}${f.p === "_" || f.p.startsWith("_/") ? f.p.slice(1).replace(/\//g, " › ") : ` › 05-Incoming › PC Data${f.p ? ` › ${f.p.replace(/\//g, " › ")}` : ""}`}` });
      }
    }
  }
  const active = new Set(info.keys());
  for (const f of e57.files || []) {
    const fk = `${f.p}/${f.n}`;
    let no = L.e57[fk]?.no || null;
    if (!no) {
      for (const m of `${f.p} ${f.n}`.matchAll(/(?:^|[^0-9])(\d{3,4})(?:[-_.](\d{1,2}))?(?=[^0-9]|$)/g)) {
        const cand = m[2] && active.has(`${m[1]}-${m[2]}`) ? `${m[1]}-${m[2]}` : active.has(m[1]) ? m[1] : null;
        if (cand) {
          no = cand;
          break;
        }
      }
    }
    // No project number: the site code in its name ("VLX_FL08_BldgD_….e57"),
    // when exactly one sub-project has it (FL35a → FL35 if no FL35a).
    let accSub: string | null = null;
    let seg = "";
    // The same scan's RCS on the drives ("…_ap.e57" ↔ "…_ap.rcs"), or the RCS
    // files with the same site code: the E57 goes where they go.
    if (!no) {
      const code = siteCodeOf(`${f.p} ${f.n}`.toUpperCase().replace(/_/g, " "));
      let at: At | null = rcsByStem.get(f.n.replace(/\.e57$/i, "").toLowerCase()) || null;
      if (!at && code) {
        const list = rcsByCode.get(code) || rcsByCode.get(code.replace(/[A-Z]$/, "")) || [];
        const places = new Map(list.map((x) => [`${x.main}|${x.sub || x.accSub || x.seg}`, x]));
        if (places.size === 1) at = [...places.values()][0];
      }
      if (at) {
        no = at.sub || at.main;
        accSub = at.accSub;
        seg = at.sub || at.accSub ? "" : at.seg;
        // An answer you gave for that RCS folder counts for its E57 too.
        const learned = seg ? L.subs[`${at.main}|${seg}`] : null;
        if (learned?.sub) {
          no = learned.sub;
          seg = "";
        }
      }
    }
    if (!no) {
      const pl = placeOf(`${f.p} ${f.n}`);
      if (pl) {
        no = pl.no;
        accSub = pl.accSub || null;
      }
    }
    if (!no) {
      asks.push({ id: `e57|${fk}`, type: "e57", file: fk, text: `Which project is the E57 "${f.n}" for?` });
      continue;
    }
    add(mainOf(no), { src: "E57", where: e57.folder || "E57", p: f.p, n: f.n, s: f.s, kind: "E57", sub: no.includes("-") ? no : null, accSub, seg, from: `${e57.folder || "E57 folder"}${f.p ? ` › ${f.p.replace(/\//g, " › ")}` : ""}` });
  }

  // ACC: every project folder by its number, across all client projects.
  const byNo = new Map<string, { accProject: AccProject; folder: AccFolder }[]>();
  for (const ap of acc.projects) for (const f of ap.active) {
    const n = numOf(f.name);
    if (n) byNo.set(n, [...(byNo.get(n) || []), { accProject: ap, folder: f }]);
  }
  const accNames = acc.projects.map((p) => p.name);

  const projects: PlanProject[] = [];
  for (const [main, fs] of files) {
    const p = info.get(main) || { no: main, name: "", client: "", status: "" };
    let accProject: string | null = null;
    let folder: AccFolder | null = null;
    let folderName: string | null = null;
    let parent: string | null = null;
    // JPMC / Chase projects (any client): OTJ 2025 › Active › Chase Banks (or
    // "Chase Bank- Close out Survey") first; then the usual search everywhere.
    const jpmc = isJpmc(p.name, p.client);
    let state: PlanProject["state"] = "toUpload";
    let why = "";
    const learnedFolder = L.folders[main];
    const learnedCreate = L.create[main];
    // The drive folder's own name ("2605BS_666_JPMC Union Sq") is the name to create.
    const driveFolder = [...(drive.get(main) || [])].map((x) => x.folder).find((x) => numOf(x) === main) || null;
    const newName = driveFolder || `${new Date().toISOString().slice(2, 4)}${new Date().toISOString().slice(5, 7)}BS_${main}_${p.name}`;

    if (!accRead) {
      state = "accNotRead";
      why = "ACC not read yet";
    } else if (learnedFolder?.folder) {
      // The confirmed folder (found by number, or chosen by hand from what ACC has).
      const ap = acc.projects.find((x) => x.name === learnedFolder.accProject);
      const hit = ap ? { accProject: ap, folder: ap.active.find((f) => f.name === learnedFolder.folder && (!learnedFolder.parent || f.parent === learnedFolder.parent)) } : null;
      accProject = learnedFolder.accProject;
      folder = hit?.folder || null;
      folderName = learnedFolder.folder;
      parent = hit?.folder?.parent || learnedFolder.parent || null;
      if (!hit?.folder) {
        state = "problem";
        why = "The confirmed ACC folder was not found in the last ACC read";
      }
    } else {
      const all = learnedFolder ? [] : byNo.get(main) || [];
      const inJpmc = jpmc ? all.filter((x) => x.accProject.name === JPMC_ACC) : [];
      const found = inJpmc.length ? inJpmc : all;
      if (found.length === 1) {
        const x = found[0];
        accProject = x.accProject.name;
        folder = x.folder;
        folderName = x.folder.name;
        parent = x.folder.parent || null;
        // One folder on ACC with this project number ("2611BS_769_…"): that is
        // the project's, even if its name is written differently from Tijori's.
        if (!sameName(nameAfterNo(x.folder.name), p.name)) why = `Found on ACC by its number as "${x.folder.name}"`;
      } else if (found.length > 1) {
        asks.push({ id: `pick|${main}`, type: "pick", no: main, text: `P${main} has ${found.length} folders on ACC. Which one is it?`, choices: found.map((x) => ({ accProject: x.accProject.name, folder: x.folder.name })) });
        state = "confirm";
        why = "Pick the ACC folder";
      } else if (learnedCreate) {
        accProject = learnedCreate.accProject;
        folderName = learnedCreate.folder;
        parent = learnedCreate.parent || null;
        why = "New folder you chose";
      } else if (jpmc && isOtj(p.client) && accNames.includes(JPMC_ACC)) {
        // Not on ACC anywhere: OTJ's go into OTJ 2025's Chase folders;
        // others (Gensler's) get the usual question below.
        accProject = JPMC_ACC;
        parent = /close\s*-?\s*out/i.test(p.name) ? "Chase Bank- Close out Survey" : "Chase Banks";
        folderName = newName;
        why = `New folder in ${JPMC_ACC} › Active › ${parent}`;
      } else {
        // No folder yet: the client's ACC project (learned, or by name).
        const alias = L.clients[clientKey(p.client)]?.acc;
        const cands = accNames.filter((n) => (alias ? norm(accBase(n)) === norm(alias) : sameName(accBase(n), p.client))).sort((a, b) => accYear(b) - accYear(a));
        if (!cands.length && !alias) {
          if (accNames.length) asks.push({ id: `client|${clientKey(p.client)}`, type: "client", no: main, client: p.client, text: `Which ACC project is the client "${p.client}" (P${main})?`, choices: [...accNames].sort() });
          state = accNames.length ? "confirm" : "noClient";
          why = accNames.length ? "Which ACC project is this client?" : "Client not on ACC yet";
        } else if (!cands.length) {
          state = "noClient";
          why = `Client "${alias}" not on ACC yet`;
        } else {
          asks.push({ id: `create|${main}`, type: "create", no: main, folder: newName, accProject: cands[0], text: `P${main} has no folder on ACC. Create "${newName}" in ${cands[0]} › Active, with Incoming, Milestones, WIP and Shared?`, choices: cands });
          state = "confirm";
          why = "Confirm the new ACC folder";
          accProject = cands[0];
          folderName = newName;
        }
      }
    }

    // Groups: (sub-project, scanner folder) → files, each checked against ACC.
    const groups = new Map<string, PlanGroup>();
    // Every point cloud this project has on ACC, wherever it is in its folder:
    // a file already there is never uploaded a second time to another place.
    const have = new Map<string, { s: number; at: string }[]>();
    for (const fo of folder ? [folder, ...(folder.subs || [])] : [])
      for (const [k, list] of Object.entries(fo.pc || {}))
        for (const x of list || []) have.set(x.n, [...(have.get(x.n) || []), { s: x.s, at: `${fo === folder ? "" : `${fo.name} › `}Point Cloud${k === "Other" ? "" : ` › ${k}`}` }]);
    for (const f of fs) {
      if (!f.kind) {
        const id = `kind|${main}|${f.seg}`;
        if (!asks.some((a) => a.id === id)) asks.push({ id, type: "kind", no: main, segment: f.seg, text: `P${main}: which Point Cloud folder for the drive folder "${f.seg || "(project folder)"}" (${f.n})?` });
      }
      const subPending = (f.src === "T:" || !!f.seg) && !f.sub && !f.accSub && (subsOf.get(main) || []).length > 0 && !L.subs[`${main}|${f.seg}`] && !!f.seg;
      if (subPending) {
        const id = `sub|${main}|${f.seg}`;
        if (!asks.some((a) => a.id === id))
          asks.push({ id, type: "sub", no: main, segment: f.seg, text: `P${main}: which sub-project is the drive folder "${f.seg}"?`, choices: [{ no: "", name: "The main project" }, ...(subsOf.get(main) || [])] });
      }
      const kind = (f.kind || "VLX") as Kind;
      const place = f.sub || f.accSub || "";
      const gk = `${place}|${kind}`;
      // The sub-folder: chosen by hand ("." = the project folder itself), else worked out.
      // (A saved name that is one of the standard folders — "E57", "Incoming" — is not a site folder: ignored.)
      const chosenRaw = (L.subFolders[`${main}|${place}|${kind}`] || L.subFolders[`${main}|${place}`])?.name;
      const chosen = chosenRaw && !STANDARD.test(chosenRaw) ? chosenRaw : undefined;
      const subInfo = f.sub ? info.get(f.sub) : null;
      const found = chosen ? (chosen === "." ? null : folder?.subs?.find((x) => x.name === chosen) || null) : f.sub ? subFolderOf(folder?.subs, f.sub, subInfo?.name || "") : f.accSub ? folder?.subs?.find((x) => x.name === f.accSub) || null : null;
      const subFolder = chosen ? (chosen === "." ? null : chosen) : f.sub ? found?.name || `${f.sub}_${subInfo?.name || ""}`.replace(/_$/, "") : f.accSub || null;
      const accFolder = subFolder ? found : folder;
      if (!groups.has(gk)) groups.set(gk, { kind, sub: f.sub, place, subFolder, subChosen: !!chosen, exists: !!accFolder?.pc?.[kind], files: [] });
      const g = groups.get(gk)!;
      const onAcc = (accFolder?.pc?.[kind] || []).some((x) => x.n === f.n && sameSize(x.s, f.s));
      const elsewhere = onAcc ? null : (have.get(f.n) || []).find((x) => x.s && sameSize(x.s, f.s)) || null;
      const key = fileKey(f.src, f.where, f.p, f.n, f.s);
      const raw = ups.uploads[key];
      // "Uploading" with no news from SyncHub for 20 minutes: it stopped (its
      // window closed, Chrome restarted…): back in the queue, tried again.
      const stale = raw && (raw.state === "uploading" || raw.state === "queued") && Date.now() - (Date.parse(raw.at) || 0) > 20 * 60000;
      const up = stale ? { ...raw, state: "failed" as const, note: `Stopped without finishing (${raw.note || "no news from SyncHub"}): tried again on the next run` } : raw;
      const st: FileState = onAcc || elsewhere || up?.state === "verified" ? "onAcc" : !f.kind || subPending || state === "confirm" || state === "noClient" || state === "accNotRead" || state === "problem" ? "waiting" : up?.state === "uploading" || up?.state === "queued" ? "uploading" : up?.state === "failed" ? "failed" : "toUpload";
      const pf: PlanFile = { key, n: f.n, s: f.s, src: f.src, where: f.where, p: f.p, from: f.from, state: st, note: elsewhere ? `Already on ACC in ${elsewhere.at}` : up?.note, at: up?.at };
      // Failed: the automatic backup waits 15 min, 30 min, 1 h … (6 h at most).
      if (st === "failed" && !stale && Date.now() - (Date.parse(up?.at || "") || 0) < Math.min(6 * 60, 15 * 2 ** Math.min(8, (up?.tries || 1) - 1)) * 60000) pf.later = true;
      g.files.push(pf);
    }
    const all = [...groups.values()].flatMap((g) => g.files);
    const counts = {
      files: all.length,
      onAcc: all.filter((f) => f.state === "onAcc").length,
      toUpload: all.filter((f) => f.state === "toUpload").length,
      uploading: all.filter((f) => f.state === "uploading").length,
      failed: all.filter((f) => f.state === "failed").length,
      waiting: all.filter((f) => f.state === "waiting").length,
      bytesToUpload: all.filter((f) => f.state === "toUpload" || f.state === "failed").reduce((a, f) => a + f.s, 0),
    };
    if (state === "toUpload") {
      if (counts.uploading) state = "uploading";
      else if (counts.failed) state = "problem";
      else if (!counts.toUpload && !counts.waiting) state = "upToDate";
      else if (!counts.toUpload && counts.waiting) {
        state = "confirm";
        why = "Answer the questions above";
      }
      why ||= state === "upToDate" ? "Everything is on ACC" : `${counts.toUpload} to upload`;
    }
    projects.push({
      no: main,
      name: p.name,
      client: p.client,
      status: p.status,
      accProject,
      accUrl: (accProject && acc.projects.find((x) => x.name === accProject)?.url) || null,
      folder: folderName,
      folderExists: !!folder,
      parent,
      state,
      why,
      groups: [...groups.values()].sort((a, b) => (a.sub || "").localeCompare(b.sub || "", undefined, { numeric: true }) || a.kind.localeCompare(b.kind)),
      counts,
    });
  }

  // One question per id; client questions once per client.
  const seen = new Set<string>();
  const uniq = asks.filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));
  // What is going up now (the latest report wins).
  const goingUp = projects
    .flatMap((p) => p.groups.flatMap((g) => g.files.filter((f) => f.state === "uploading").map((f) => ({ n: f.n, no: p.no, note: f.note, at: f.at }))))
    .sort((a, b) => (b.at || "").localeCompare(a.at || ""));
  const uploading = goingUp.length ? { ...goingUp[0], files: goingUp.length } : null;
  return {
    accReadAt: acc.readAt,
    e57ReadAt: e57.readAt,
    e57Folder: e57.folder,
    run: store.run,
    projects: projects.sort((a, b) => b.no.localeCompare(a.no, undefined, { numeric: true })),
    asks: uniq,
    learned: L,
    // A test SyncHub never finished (restarted meanwhile) can be run again.
    test: ups.test && ["queued", "uploading"].includes(ups.test.state) && Date.now() - (Date.parse(ups.test.at) || 0) > 30 * 60000 ? { ...ups.test, state: "failed", note: "Stopped without finishing: run it again" } : ups.test,
    readFirst: (store.readFirst || []).map((n) => ({ name: n, url: acc.projects.find((x) => x.name === n)?.url || null })),
    drives: await driveRootsSummary(),
    accTree: acc.projects
      .filter((ap) => ap.active.length)
      .map((ap) => ({
        name: ap.name,
        groups: [...new Set([...ap.active.filter((f) => !numOf(f.name) && !f.parent).map((f) => f.name), ...ap.active.map((f) => f.parent).filter((x): x is string => !!x)])].sort(),
        folders: ap.active.filter((f) => numOf(f.name)).map((f) => ({ name: f.name, parent: f.parent, subs: (f.subs || []).map((x) => x.name) })),
      })),
    totals: {
      toUploadFiles: projects.reduce((a, p) => a + p.counts.toUpload + p.counts.failed, 0),
      toUploadBytes: projects.reduce((a, p) => a + p.counts.bytesToUpload, 0),
      onAccFiles: projects.reduce((a, p) => a + p.counts.onAcc, 0),
      projectsToUpload: projects.filter((p) => p.counts.toUpload + p.counts.failed > 0).length,
      uploading,
    },
  };
}

// ACC shows sizes rounded to one decimal ("2.3 GB", "212.4 MB"), and SyncHub
// reads that text, so the same file matches when the drive size rounds to the
// same figure (1024- or 1000-based units, half a step either way).
export function sameSize(acc: number | undefined, drive: number | undefined): boolean {
  if (!acc || !drive) return true;
  return [1024, 1000].some((b) => {
    const unit = drive >= b ** 3 ? b ** 3 : drive >= b ** 2 ? b ** 2 : b;
    return Math.abs(acc - drive) <= unit * 0.06;
  });
}
