import { getIvionStoreRecent, linkSite, mergeLedger, scanKey, type IvRecord, type IvSiteDetail, type IvTask } from "@/lib/ivion";
import { getTijoriStore } from "@/lib/timetracking";

// The IVION page, worked out once per read (saved result "ivion"):
//   Now                 cards, tasks running, sites that need a look, every project
//   Processing          recently processed (tracked to the bundle), then what is coming in
//   Dataset management  added / in a bundle, bundle loaded or unloaded
// Rules (from the LPL Las Vegas check):
//  - only datasets on the site now are counted; one that left IVION is shown
//    under its own project number as "removed from IVION", never as waiting;
//  - Recorded at is IVION's own value; the time in the file name (the
//    scanner's clock) only when IVION's is not known, and marked as such;
//  - a processing task's finish = its start + its duration;
//  - a project is done when every current dataset is in a bundle.

export type DsState = "uploading" | "failed" | "ready" | "processing" | "processed" | "added" | "bundled";
export const DS_ORDER: DsState[] = ["failed", "uploading", "ready", "processing", "processed", "added", "bundled"];

export type ViewDataset = {
  key: string;
  name: string;
  site: string;
  state: DsState;
  recordedAt: string | null;
  recordedFrom: "ivion" | "file name" | null;
  firstSeen: string | null; // when SyncHub first saw it (null: already there at the first read)
  task?: string | null;
  processingStartedAt?: string | null;
  processingFinishedAt?: string | null;
  processedAt?: string | null;
  panoramas: number;
  size?: string;
  isNew: boolean; // came in during the last 14 days and is not in a bundle yet
  flags: string[]; // "Belongs to P756", "Duplicate of …", "Re-scan of FL01_SC01 (…)"
};
export type RemovedDataset = { name: string; site: string; recordedAt: string | null; panoramas: number; goneAt: string | null };
export type ViewTask = { site: string; no: string | null; name: string; status: string; startedAt: string | null; finishesAt: string | null; duration?: string; datasets: number; percent: number | null };
export type ViewSite = {
  name: string;
  description: string | null;
  no: string | null; // linked project
  how: string | null; // how it was linked
  live: "live" | "unloaded" | "empty" | "unknown";
  panoramas: number;
  storage: string;
  bundles: { name: string; loaded: boolean | null; datasets: number | null; panoramas: number | null }[] | null;
  bundleState: "loaded" | "unloaded" | "partly" | "none" | "unknown";
  datasets: ViewDataset[];
  removed: RemovedDataset[];
  running: ViewTask[];
  readAt: string | null;
  handover: { cropped?: string | null; cerqa?: string | null; nas?: string | null };
  issues: string[]; // why it needs a look
};
export type Counts = Record<DsState, number> & { total: number; panoramas: number };
export type ViewProject = {
  no: string; // main number, e.g. "789"; sub-projects in `subs`
  name: string;
  client: string;
  status: string; // Tijori
  sites: ViewSite[];
  subs: ViewProject[];
  counts: Counts;
  stage: "coming in" | "processing" | "to add" | "to bundle" | "done" | "no data";
  isNew: boolean;
  latest: number; // newest activity (ms)
  added: number; // Tijori "Added on" (ms)
  issues: number;
  removed: RemovedDataset[]; // datasets of this project that left IVION
};
export type IvionView = {
  readAt: string | null;
  usageReadAt: string | null;
  lastFullAt: string | null;
  refreshAt: string | null;
  scan: { kind?: string; startedAt?: string; finishedAt?: string; done?: number; total?: number } | null;
  cards: {
    liveSites: number;
    unloadedSites: number;
    emptySites: number;
    sites: number;
    panoramas: { used: number; total: number } | null;
    storage: { used: string; total: string } | null;
    balance: { used: number; total: number } | null;
    needsLook: number;
  };
  running: ViewTask[];
  needsLook: { site: string; no: string | null; issue: string }[];
  projects: ViewProject[];
  unlinked: ViewSite[];
  // Sites deleted from IVION in the last 180 days (site tracker: "Site deleted").
  gone?: { name: string; no: string | null; goneAt: string; bundles: string[] }[];
  tijori: { no: string; name?: string; client?: string }[]; // for linking a site
};

const DONE_T = /^(FINISHED|FAILED|CANCEL+ED|ABORTED|ERROR|DONE|COMPLETED|SUCCESS|STOPPED)$/;
const PENDING_UP = /INCOMPLETE|VALIDAT|UPLOADING|PENDING/;
const FAILED_UP = /FAIL|ERROR|CORRUPT/;
const DAY = 86_400_000;
const keyOf = (n: string) => scanKey(n || "") || (n || "").toLowerCase().trim();
const realIso = (x?: string | null) => (x && x !== "initial" ? x : null);
const ms = (x?: string | null) => (x && x !== "initial" ? Date.parse(x) || 0 : 0);
// An ISO time with a zone (IVION's own) vs. a file-name time without one.
const hasZone = (x?: string | null) => !!x && /(Z|[+-]\d{2}:?\d{2})$/.test(x);

// "4 hours", "1 hour 20 minutes", "35 minutes", "2 days" → ms
export function durationMs(s?: string | null): number | null {
  if (!s) return null;
  let t = 0;
  const re = /(\d+(?:\.\d+)?)\s*(second|sec|minute|min|hour|hr|h|day|d)\w*/gi;
  let m: RegExpExecArray | null;
  let any = false;
  while ((m = re.exec(s))) {
    any = true;
    const n = Number(m[1]);
    const u = m[2].toLowerCase();
    t += n * (u.startsWith("s") ? 1e3 : u.startsWith("mi") ? 6e4 : u.startsWith("h") ? 3.6e6 : 8.64e7);
  }
  if (!any && /an? hour/i.test(s)) return 3.6e6;
  if (!any && /a minute/i.test(s)) return 6e4;
  return any ? t : null;
}

// Project number written in a dataset name: "VLX_P789-3_LPL…" → "789-3",
// "VLX_694_richards…" → "694", "VLX_p699_fl7…" → "699". Null if none.
export function projectInName(name: string): string | null {
  // Dates in names ("2026-12-18", "12.17.26") are not project numbers.
  const base = (name || "").split(" ")[0].replace(/\d{4}-\d{2}-\d{2}[_\d.]*/g, "").replace(/\d{1,2}\.\d{1,2}\.\d{2,4}/g, "");
  const m = /(?:^|[_\s-])(?:VLX|BLK|REVO|PANO)?[_-]?P?(\d{3,4})(?:-(\d{1,3}))?(?=[_\s.-]|$)/i.exec(base.replace(/^(VLX|BLK|REVO)[_-]?/i, "_"));
  if (!m) return null;
  return m[2] ? `${m[1]}-${m[2]}` : m[1];
}
const mainOf = (no: string) => no.split(/[-.]/)[0];

// Same area scanned more than once: the name without its dates and initials.
//   "VLX_P789-3_LPL_..._FL01_SC01_12.17.26_NK 2026-12-18_19.03.30" → "vlx_p789-3_lpl_..._fl01_sc01"
export function areaKey(name: string): string {
  return (name || "")
    .split(" ")[0]
    .toLowerCase()
    .replace(/[_-]\d{1,2}\.\d{1,2}\.\d{2,4}/g, "")
    .replace(/[_-]\d{4}-\d{2}-\d{2}.*$/, "")
    .replace(/[_-][a-z]{2,3}$/, "");
}
const areaLabel = (name: string) => {
  const m = /(FL\d+|L\d+|LVL\d+|LEVEL\d+|ROOF|BSMT|B\d+)[_-]?(SC\d+(?:_EXT|_INT)?|EXT|INT)?/i.exec(name);
  return m ? m[0].toUpperCase() : name.split(" ")[0];
};
const dayOf = (iso?: string | null) => (iso ? new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 10) : "");
const shortDay = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) : "?");

function taskFor(tasks: IvTask[], name: string): IvTask | null {
  const k = keyOf(name);
  return tasks.find((t) => (t.datasetNames || []).some((n) => keyOf(n) === k)) || null;
}

function siteView(
  name: string,
  site: { description?: string | null; firstSeen: string },
  d: IvSiteDetail | undefined,
  ledger: IvRecord[],
  usage: { panoramas: number; storage: string } | undefined,
  link: { no: string; how: string } | null,
  handover: ViewSite["handover"],
  now: number
): ViewSite {
  const tasks = d?.tasks || [];
  const uploads = new Map((d?.uploads || []).map((u) => [keyOf(u.name), u]));
  const processed = new Map((d?.processed || []).map((p) => [keyOf(p.name), p]));
  const unb = new Set((d?.unbundledNames || []).map(keyOf));
  const bundlesRead = Array.isArray(d?.bundles);
  const running: ViewTask[] = tasks
    .filter((t) => t.status && !DONE_T.test(t.status))
    .map((t) => {
      return { site: name, no: link?.no || null, name: t.name, status: t.status, startedAt: t.startedAt || null, finishesAt: null, duration: t.duration, datasets: t.datasets || 0, percent: t.percent ?? null };
    });
  const anyRunning = running.length > 0;
  const knownTaskSets = tasks.some((t) => t.datasetNames);

  const datasets: ViewDataset[] = [];
  const removed: RemovedDataset[] = [];
  for (const r of ledger) {
    const k = keyOf(r.name);
    if (r.gone) {
      removed.push({ name: r.name, site: name, recordedAt: realIso(r.recordedAt), panoramas: r.panoramas || 0, goneAt: r.gone });
      continue;
    }
    const up = uploads.get(k);
    const pr = processed.get(k);
    const task = taskFor(tasks, r.name);
    let state: DsState;
    const pStatus = (pr?.status || r.status || "").toUpperCase();
    if (pr || r.processedAt || r.status) {
      if (!pStatus.startsWith("ADDED")) state = "processed";
      else if (unb.has(k)) state = "added";
      // In a bundle only when IVION listed at least one bundle: with none
      // listed (or the list not read), "added" is all that is known.
      else state = bundlesRead && (d?.bundles?.length || 0) > 0 ? "bundled" : "added";
    } else if (FAILED_UP.test((up?.status || r.uploadStatus || "").toUpperCase())) state = "failed";
    else if (PENDING_UP.test((up?.status || r.uploadStatus || "").toUpperCase())) state = "uploading";
    else if (task ? !DONE_T.test(task.status) : !knownTaskSets && anyRunning) state = "processing";
    else state = "ready";
    // Recorded at: IVION's own value; the file name's only if that is all there is.
    const ivRec = up?.recordedAt || (hasZone(r.recordedAt) ? r.recordedAt : null);
    const recordedAt = ivRec || realIso(r.recordedAt);
    const started = task?.startedAt || null;
    const dur = durationMs(task?.duration);
    const fin = started && dur && task && DONE_T.test(task.status) ? new Date(Date.parse(started) + dur).toISOString() : null;
    const firstSeen = realIso(r.firstSeen);
    datasets.push({
      key: r.key,
      name: r.name,
      site: name,
      state,
      recordedAt,
      recordedFrom: ivRec ? "ivion" : recordedAt ? "file name" : null,
      firstSeen,
      task: task?.name || null,
      processingStartedAt: started,
      processingFinishedAt: fin,
      processedAt: pr?.processedAt || realIso(r.processedAt),
      panoramas: pr?.panoramas ?? r.panoramas ?? up?.panoramas ?? 0,
      size: r.size || pr?.size,
      isNew: state !== "bundled" && !!firstSeen && now - ms(firstSeen) < 14 * DAY,
      flags: [],
    });
  }
  // ---- what looks off ---------------------------------------------------
  const issues: string[] = [];
  const own = link?.no ? mainOf(link.no) : null;
  for (const x of datasets) {
    const inName = projectInName(x.name);
    if (own && inName && mainOf(inName) !== own) x.flags.push(`Belongs to P${inName}`);
  }
  const byArea = new Map<string, ViewDataset[]>();
  for (const x of datasets) {
    const a = areaKey(x.name);
    if (a) (byArea.get(a) || byArea.set(a, []).get(a)!).push(x);
  }
  for (const group of byArea.values()) {
    if (group.length < 2) continue;
    const days = new Set(group.map((x) => dayOf(x.recordedAt)));
    const label = areaLabel(group[0].name);
    for (const x of group) {
      if (days.size === 1) x.flags.push(`Duplicate: ${group.length} scans of ${label} on ${shortDay(x.recordedAt)}`);
      else x.flags.push(`Re-scan of ${label} (${[...days].sort().map((dd) => shortDay(dd + "T12:00:00Z")).join(" and ")})`);
    }
  }
  const flagged = datasets.filter((x) => x.flags.length);
  for (const f of [...new Set(flagged.flatMap((x) => x.flags))]) issues.push(f);
  const stale = (x: ViewDataset, days: number) => ms(x.processedAt) && now - ms(x.processedAt) > days * DAY;
  const notAdded = datasets.filter((x) => x.state === "processed" && stale(x, 3));
  if (notAdded.length) issues.push(`${notAdded.length} processed ${notAdded.length === 1 ? "dataset" : "datasets"} not added to dataset management for over 3 days`);
  const noBundle = datasets.filter((x) => x.state === "added" && stale(x, 2));
  if (noBundle.length) issues.push(`${noBundle.length} ${noBundle.length === 1 ? "dataset" : "datasets"} in dataset management but not in a bundle`);
  const failed = datasets.filter((x) => x.state === "failed");
  if (failed.length) issues.push(`${failed.length} ${failed.length === 1 ? "upload" : "uploads"} failed`);
  const failedTasks = tasks.filter((t) => /FAILED|ERROR|ABORTED/.test(t.status || "") && now - ms(t.startedAt) < 14 * DAY);
  if (failedTasks.length) issues.push(`Processing task failed: ${failedTasks[0].name}`);

  const live: ViewSite["live"] = !usage ? "unknown" : usage.panoramas > 0 ? "live" : /[1-9]/.test(usage.storage) ? "unloaded" : "empty";
  const bl = d?.bundles;
  const bundleState: ViewSite["bundleState"] = !bl ? "unknown" : !bl.length ? "none" : bl.every((b) => b.loaded === true) ? "loaded" : bl.every((b) => b.loaded === false) ? "unloaded" : "partly";
  return {
    name,
    description: site.description || null,
    no: link?.no || null,
    how: link?.how || null,
    live,
    panoramas: usage?.panoramas || 0,
    storage: usage?.storage || "",
    bundles: bl ? bl.map((b) => ({ name: b.name, loaded: b.loaded, datasets: b.datasets ?? null, panoramas: b.panoramas ?? null })) : null,
    bundleState,
    datasets: datasets.sort((a, b) => ms(b.recordedAt) - ms(a.recordedAt)),
    removed,
    running,
    readAt: d?.readAt || null,
    handover,
    issues,
  };
}

const emptyCounts = (): Counts => ({ uploading: 0, failed: 0, ready: 0, processing: 0, processed: 0, added: 0, bundled: 0, total: 0, panoramas: 0 });
function countOf(sites: ViewSite[]): Counts {
  const c = emptyCounts();
  for (const s of sites)
    for (const x of s.datasets) {
      c[x.state]++;
      c.total++;
      c.panoramas += x.panoramas || 0;
    }
  return c;
}
function stageOf(c: Counts): ViewProject["stage"] {
  if (!c.total) return "no data";
  if (c.failed || c.uploading || c.ready) return "coming in";
  if (c.processing) return "processing";
  if (c.processed) return "to add";
  if (c.added) return "to bundle";
  return "done";
}
const latestOf = (sites: ViewSite[]) =>
  Math.max(0, ...sites.flatMap((s) => [...s.datasets.flatMap((x) => [ms(x.recordedAt), ms(x.processedAt), ms(x.firstSeen)]), ...s.running.map((t) => ms(t.startedAt))]));

export async function buildIvionView(): Promise<IvionView> {
  const now = Date.now();
  const [store, tj] = await Promise.all([getIvionStoreRecent(30_000), getTijoriStore()]);
  // Every Tijori project (Projects page, plus sub-projects only in the Production Tracker).
  const info = new Map<string, { no: string; name?: string; client?: string; status?: string; added?: string }>();
  for (const p of tj.projects) info.set(p.no, { no: p.no, name: p.name, client: p.client, status: p.status, added: p.added });
  for (const r of [...tj.archiveRows, ...tj.rows]) {
    const cur = info.get(r.no);
    info.set(r.no, { no: r.no, name: cur?.name || r.name, client: cur?.client || r.client, status: r.status || cur?.status, added: cur?.added || r.added });
  }
  const tp = [...info.values()].map((p) => ({ no: p.no, name: p.name, client: p.client }));

  const sites: ViewSite[] = [];
  const gone: NonNullable<IvionView["gone"]> = [];
  for (const s of Object.values(store.sites)) {
    if (s.gone) {
      if (now - (Date.parse(s.gone) || 0) < 180 * 864e5) {
        const d = store.details[s.name];
        const link = linkSite(s, d, tp, store.links[s.name]);
        gone.push({ name: s.name, no: link?.no || null, goneAt: s.gone, bundles: (d?.bundles || []).map((b) => b.name).slice(0, 10) });
      }
      continue;
    }
    const d = store.details[s.name];
    const link = linkSite(s, d, tp, store.links[s.name]);
    const ledger = Object.values(mergeLedger(store.ledger?.[s.name] || {}));
    sites.push(siteView(s.name, s, d, ledger, store.usage?.sites?.[s.name], link ? { no: link.no, how: link.how } : null, store.handover?.[s.name] || {}, now));
  }

  // Datasets that left IVION: under the project in their own name, else the site's.
  const removedBy = new Map<string, RemovedDataset[]>();
  for (const s of sites) {
    for (const r of s.removed) {
      const inName = projectInName(r.name);
      const no = inName && info.has(inName) ? inName : inName && info.has(mainOf(inName)) ? mainOf(inName) : s.no;
      if (no) (removedBy.get(no) || removedBy.set(no, []).get(no)!).push(r);
    }
  }

  // Projects: main number with its sub-projects.
  const byNo = new Map<string, ViewSite[]>();
  for (const s of sites) if (s.no) (byNo.get(s.no) || byNo.set(s.no, []).get(s.no)!).push(s);
  const mains = new Map<string, ViewProject>();
  const make = (no: string, siteList: ViewSite[]): ViewProject => {
    const p = info.get(no);
    const counts = countOf(siteList);
    return {
      no,
      name: p?.name || "",
      client: p?.client || "",
      status: p?.status || "",
      sites: siteList,
      subs: [],
      counts,
      stage: stageOf(counts),
      isNew: siteList.some((s) => s.datasets.some((x) => x.isNew)),
      latest: latestOf(siteList),
      added: ms(p?.added || null),
      issues: siteList.reduce((a, s) => a + s.issues.length, 0),
      removed: removedBy.get(no) || [],
    };
  };
  const nos = [...new Set([...byNo.keys(), ...removedBy.keys()])];
  for (const no of nos.filter((n) => mainOf(n) === n)) mains.set(no, make(no, byNo.get(no) || []));
  for (const no of nos.filter((n) => mainOf(n) !== n)) {
    const m = mainOf(no);
    if (!mains.has(m)) mains.set(m, make(m, []));
    mains.get(m)!.subs.push(make(no, byNo.get(no) || []));
  }
  // Roll the sub-projects up into the main row.
  for (const p of mains.values()) {
    if (!p.subs.length) continue;
    p.subs.sort((a, b) => a.no.localeCompare(b.no, undefined, { numeric: true }));
    const all = [...p.sites, ...p.subs.flatMap((s) => s.sites)];
    p.counts = countOf(all);
    p.stage = stageOf(p.counts);
    p.isNew = p.isNew || p.subs.some((s) => s.isNew);
    p.latest = Math.max(p.latest, ...p.subs.map((s) => s.latest));
    p.issues += p.subs.reduce((a, s) => a + s.issues, 0);
  }
  // Only projects with IVION data (or removed datasets) are listed.
  const projects = [...mains.values()].filter((p) => p.counts.total || p.removed.length || p.subs.some((s) => s.removed.length) || p.sites.length || p.subs.length);

  const usage = store.usage;
  const usageSites = Object.values(usage?.sites || {});
  const needsLook = sites.flatMap((s) => s.issues.map((issue) => ({ site: s.name, no: s.no, issue })));
  const running = sites.flatMap((s) => s.running).sort((a, b) => ms(b.startedAt) - ms(a.startedAt));
  const inst = store.instance;
  return {
    readAt: store.sitesReadAt || null,
    usageReadAt: usage?.readAt || null,
    lastFullAt: store.scan?.kind === "full" ? store.scan.finishedAt || null : null,
    refreshAt: store.refreshAt || null,
    scan: store.scan || null,
    cards: {
      liveSites: usageSites.filter((u) => u.panoramas > 0).length,
      unloadedSites: usageSites.filter((u) => !(u.panoramas > 0) && /[1-9]/.test(u.storage)).length,
      emptySites: usageSites.filter((u) => !(u.panoramas > 0) && !/[1-9]/.test(u.storage)).length,
      sites: sites.length,
      panoramas: usage?.panoramas || inst?.panoramas || null,
      storage: inst?.storage || (usage?.instanceStorage ? { used: usage.instanceStorage, total: "" } : null),
      balance: inst?.balance || null,
      needsLook: new Set(needsLook.map((x) => x.site)).size,
    },
    running,
    needsLook,
    projects,
    unlinked: sites.filter((s) => !s.no),
    gone,
    tijori: tp,
  };
}
