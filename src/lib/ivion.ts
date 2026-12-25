import { readJson, writeJson } from "@/lib/synchub-store";
import { getTijoriStore } from "@/lib/timetracking";
import { listOf, notify, type Note } from "@/lib/notifications";

// What SyncHub reads from IVION through your signed-in browser:
//  - the list of all sites (name, description, last published),
//  - per site: processing tasks, processed data, and (from Dataset
//    management) the alignment bundles, loaded or unloaded, and running tasks.
// Each IVION site is linked to its Tijori project (Tijori's name is the
// reference; IVION names are often an address, a number or a shortened name).

export type IvTask = {
  name: string;
  startedAt?: string | null; // ISO
  started?: string; // as IVION shows it
  duration?: string;
  status: string; // FINISHED, RUNNING, FAILED, …
  datasets?: number;
  failed?: number;
  size?: string;
  area?: string;
  units?: string;
  percent?: number | null;
  datasetNames?: string[]; // the datasets in this task (from the task's own list)
};
export type IvDataset = {
  name: string;
  status: string; // ADDED = in dataset management
  processedAt?: string | null; // ISO
  panoramas?: number;
  area?: string;
  size?: string;
  units?: string;
};
export type IvUpload = {
  name: string;
  status: string; // empty once uploaded
  recordedAt?: string | null; // ISO
  panoramas?: number;
  area?: string;
  size?: string;
};
export type IvBundle = {
  name: string;
  loaded: boolean | null;
  datasets?: number;
  maps?: number;
  panoramas?: number | null;
  panoramasTotal?: number | null;
};
export type IvSiteDetail = {
  id?: string | null;
  readAt: string;
  tasks: IvTask[];
  processed: IvDataset[];
  processedTotal?: number;
  uploads?: IvUpload[];
  uploadsTotal?: number;
  bundles?: IvBundle[] | null; // null: not read
  unbundled?: number;
  unbundledNames?: string[]; // in dataset management, not in a bundle yet
  // Of those: scans loaded (IVION shows "Unload") or not ("Load"); missing: not read.
  unbundledLoaded?: Record<string, boolean | null>;
  bundleTasks?: string[];
  error?: string | null;
  // Reads in a row that found a list empty although it had rows before (a
  // panel that did not load). After 3 in a row the empty list is believed.
  emptyReads?: { tasks?: number; processed?: number; uploads?: number };
};
export type IvSite = {
  name: string;
  description?: string | null;
  lastPublished?: string | null; // ISO
  lastPublishedText?: string | null;
  firstSeen: string;
  gone?: string | null; // no longer in IVION's list
};
// The permanent record of one dataset (one scan), kept even after it is
// deleted from IVION.
export type IvRecord = {
  key: string;
  name: string;
  recordedAt?: string | null;
  firstSeen: string; // ISO, or "initial" for what was there at the first read
  uploadStatus?: string | null; // last upload status seen ("" once uploaded)
  uploadedSeen?: string | null; // first seen in the upload list
  uploadCompleteAt?: string | null; // when a read first saw its upload finish (only when actually seen)
  processedAt?: string | null;
  processedSeen?: string | null; // first seen in processed data
  status?: string | null; // processed status (ADDED, …)
  addedSeen?: string | null; // first seen as ADDED
  panoramas?: number;
  area?: string;
  size?: string;
  lastSeen: string;
  gone?: string | null; // no longer in IVION's lists
};
export type IvHandover = { cropped?: string | null; cerqa?: string | null; nas?: string | null };

type IvionStore = {
  sitesReadAt?: string;
  sites: Record<string, IvSite>;
  details: Record<string, IvSiteDetail>;
  // When each dataset / task was first seen ("initial" = already there at the first read).
  seen?: Record<string, { datasets: Record<string, string>; tasks: Record<string, string>; uploads?: Record<string, string> }>;
  instance?: {
    storage?: { used: string; total: string };
    balance?: { used: number; total: number };
    panoramas?: { used: number; total: number };
    readAt?: string;
  };
  scan?: { startedAt?: string; finishedAt?: string; done?: number; total?: number; kind?: "full" | "busy" };
  links: Record<string, string | null>; // site → Tijori project number (set by you)
  refreshAt?: string | null; // "Refresh now" pressed on the dashboard
  ledger?: Record<string, Record<string, IvRecord>>;
  // IVION's Subscription page: every site's panoramas and storage.
  usage?: {
    readAt: string;
    plan?: string | null;
    instanceStorage?: string | null;
    panoramas?: { used: number; total: number } | null;
    users?: { used: number; total: number } | null;
    sites: Record<string, { panoramas: number; storage: string }>;
    error?: string | null;
  }; // site → scan key → record
  handover?: Record<string, IvHandover>; // site → steps done outside IVION (ticked by you)
};

const FILE = "ivion.json";

export async function getIvionStore(): Promise<IvionStore> {
  const s = await readJson<Partial<IvionStore>>(FILE, {});
  return { sites: s.sites || {}, details: s.details || {}, links: s.links || {}, ...s } as IvionStore;
}

// For pages and status checks that only read: the store as read in the last
// `maxAgeMs` by this server instance, instead of downloading it again on
// every call. Never used before a change is saved.
let recent: { at: number; store: Promise<IvionStore> } | null = null;
export function getIvionStoreRecent(maxAgeMs = 60_000): Promise<IvionStore> {
  if (recent && Date.now() - recent.at < maxAgeMs) return recent.store;
  const store = getIvionStore();
  recent = { at: Date.now(), store };
  store.catch(() => (recent = null));
  return store;
}

const str = (v: unknown, n = 200) => (typeof v === "string" ? v.slice(0, n) : undefined);
const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : undefined;
};
const iso = (v: unknown) => {
  if (typeof v !== "string" || !v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

// SyncHub: the site list.
export async function saveIvionSites(sitesIn: unknown) {
  if (!Array.isArray(sitesIn) || !sitesIn.length) return { sites: 0 };
  const store = await getIvionStore();
  const now = new Date().toISOString();
  const seen = new Set<string>();
  const initial = !Object.keys(store.sites).length; // the first read sets the baseline
  for (const x of sitesIn.slice(0, 3000) as Record<string, unknown>[]) {
    const name = str(x?.name, 200)?.trim();
    if (!name) continue;
    seen.add(name);
    const prev = store.sites[name];
    store.sites[name] = {
      name,
      description: str(x.description, 300) ?? null,
      lastPublished: iso(x.lastPublished),
      lastPublishedText: str(x.lastPublishedText, 60) ?? null,
      firstSeen: prev?.firstSeen || (initial ? "initial" : now),
      gone: null,
    };
  }
  const gone: string[] = [];
  for (const s of Object.values(store.sites))
    if (!seen.has(s.name) && !s.gone) {
      s.gone = now;
      gone.push(s.name);
    }
  store.sitesReadAt = now;
  await writeJson(FILE, store);
  recent = null;
  const added = [...seen].filter((n) => store.sites[n].firstSeen === now);
  if (!initial) {
    // New sites that cannot be linked to a Tijori project by themselves.
    let unlinked = new Set<string>();
    if (added.length) {
      const tj = await getTijoriStore().catch(() => null);
      const projects = tj ? tj.projects.map((p) => ({ no: p.no, name: p.name, client: p.client })) : [];
      unlinked = new Set(added.filter((n) => projects.length && !store.links[n] && !linkSite(store.sites[n], undefined, projects, null)));
    }
    await notify([
      ...added.map((n) => ({ kind: "ivion" as const, level: "info" as const, title: `New IVION site: ${n}`, body: store.sites[n].description || undefined, href: `/ivion?site=${encodeURIComponent(n)}`, key: `iv-site-${n}` })),
      ...[...unlinked].map((n) => ({ kind: "ivion" as const, level: "warning" as const, title: `IVION site not linked to a Tijori project: ${n}`, body: "Open it on the IVION page and link it to its project.", href: `/ivion?site=${encodeURIComponent(n)}`, key: `iv-unlinked-${n}` })),
      ...gone.map((n) => ({ kind: "ivion" as const, level: "warning" as const, title: `IVION site removed: ${n}`, href: "/ivion", key: `iv-gone-${n}` })),
    ]);
  }
  return { sites: seen.size };
}

// SyncHub: one site's details.
export async function saveIvionSite(d: Record<string, unknown>, batch?: { store: IvionStore; notes: Parameters<typeof notify>[0] }) {
  const name = str(d?.name, 200)?.trim();
  if (!name) return { ok: false };
  const store = batch ? batch.store : await getIvionStore();
  let tasks = (Array.isArray(d.tasks) ? d.tasks : []).slice(0, 100).map((t: Record<string, unknown>) => ({
    name: str(t.name, 200) || "",
    startedAt: iso(t.startedAt),
    started: str(t.started, 80),
    duration: str(t.duration, 40),
    status: (str(t.status, 40) || "").toUpperCase(),
    datasets: num(t.datasets),
    failed: num(t.failed),
    size: str(t.size, 30),
    area: str(t.area, 30),
    units: str(t.units, 30),
    percent: typeof t.percent === "number" ? Math.max(0, Math.min(100, t.percent)) : null,
    datasetNames: Array.isArray(t.datasetNames) ? (t.datasetNames as unknown[]).slice(0, 100).map((x) => String(x).slice(0, 300)) : undefined,
  }));
  let processed = (Array.isArray(d.processed) ? d.processed : []).slice(0, 400).map((p: Record<string, unknown>) => ({
    name: str(p.name, 300) || "",
    status: (str(p.status, 40) || "").toUpperCase(),
    processedAt: iso(p.processedAt),
    panoramas: num(p.panoramas),
    area: str(p.area, 30),
    size: str(p.size, 30),
    units: str(p.units, 30),
  }));
  let uploads = (Array.isArray(d.uploads) ? d.uploads : []).slice(0, 400).map((u: Record<string, unknown>) => ({
    name: str(u.name, 300) || "",
    status: (str(u.status, 40) || "").toUpperCase(),
    recordedAt: iso(u.recordedAt),
    panoramas: num(u.panoramas),
    area: str(u.area, 30),
    size: str(u.size, 30),
  }));
  const prev = store.details[name];
  // A list that comes back empty although it had rows last time is most
  // likely a panel that did not load in time: keep the last rows (up to 3 such
  // reads in a row), so nothing looks deleted and then "new" again.
  const emptyReads = { ...(prev?.emptyReads || {}) };
  let glitch = false;
  const keep = <T,>(key: "tasks" | "processed" | "uploads", now: T[], before: T[] | undefined): T[] => {
    if (!now.length && before && before.length) {
      emptyReads[key] = (emptyReads[key] || 0) + 1;
      if (emptyReads[key]! < 3) {
        glitch = true;
        return before;
      }
    } else emptyReads[key] = 0;
    return now;
  };
  tasks = keep("tasks", tasks, prev?.tasks as typeof tasks | undefined);
  processed = keep("processed", processed, prev?.processed as typeof processed | undefined);
  if (Array.isArray(d.uploads)) uploads = keep("uploads", uploads, prev?.uploads as typeof uploads | undefined);
  const bundles = Array.isArray(d.bundles)
    ? d.bundles.slice(0, 50).map((b: Record<string, unknown>) => ({
        name: str(b.name, 200) || "",
        loaded: typeof b.loaded === "boolean" ? b.loaded : null,
        datasets: num(b.datasets),
        maps: num(b.maps),
        panoramas: typeof b.panoramas === "number" ? b.panoramas : null,
        panoramasTotal: typeof b.panoramasTotal === "number" ? b.panoramasTotal : null,
      }))
    : prev?.bundles ?? null; // a quick read without bundles keeps the last ones
  // Remember when each dataset and task first appeared, to mark what is new.
  const seenAll = (store.seen ||= {});
  const first = !seenAll[name];
  const seen = (seenAll[name] ||= { datasets: {}, tasks: {} });
  const nowIso = new Date().toISOString();
  for (const p of processed) if (p.name && !seen.datasets[p.name]) seen.datasets[p.name] = first ? "initial" : nowIso;
  for (const t of tasks) if (t.name && !seen.tasks[t.name]) seen.tasks[t.name] = first ? "initial" : nowIso;
  // Uploads were added in SyncHub 0.9.1: the first read with them is the baseline.
  const firstUploads = !seen.uploads;
  const seenUp = (seen.uploads ||= {});
  for (const u of uploads) if (u.name && !seenUp[u.name]) seenUp[u.name] = firstUploads ? "initial" : nowIso;
  // The permanent record.
  // One record per scan (older records keyed by name|time are merged first).
  const led = ((store.ledger ||= {})[name] = mergeLedger((store.ledger || {})[name] || {}));
  const firstLedger = !Object.keys(led).length;
  // Scans already known before this read: never announced as new again.
  const known = {
    up: new Set(Object.values(led).filter((x) => x.uploadedSeen).map((x) => x.key)),
    proc: new Set(Object.values(led).filter((x) => x.processedAt || x.status).map((x) => x.key)),
  };
  const rec = (key: string, nm: string): IvRecord =>
    (led[key] ||= { key, name: nm, firstSeen: firstLedger ? "initial" : nowIso, lastSeen: nowIso });
  for (const u of uploads) {
    if (!u.name) continue;
    const isNewUpload = !led[scanKey(u.name) || u.name];
    const r = rec(scanKey(u.name) || u.name, u.name);
    r.recordedAt = u.recordedAt || r.recordedAt;
    // When the upload finished, only when a read actually sees it happen: it
    // was incomplete at the last read and is complete now, or it is a new
    // upload that is already complete. Otherwise the time stays unknown.
    const pending = (x?: string | null) => /INCOMPLETE|VALIDAT|UPLOADING|PENDING|FAIL|ERROR|CORRUPT/.test((x || "").toUpperCase());
    if (!pending(u.status) && !r.uploadCompleteAt && !firstLedger && (pending(r.uploadStatus) || (isNewUpload && r.firstSeen !== "initial"))) r.uploadCompleteAt = nowIso;
    // An upload is a readable name: keep it as the record's name.
    r.name = u.name;
    r.uploadStatus = u.status;
    r.uploadedSeen ||= nowIso;
    r.panoramas = u.panoramas ?? r.panoramas;
    r.area = u.area || r.area;
    r.size = u.size || r.size;
    r.lastSeen = nowIso;
    r.gone = null;
  }
  for (const p of processed) {
    if (!p.name) continue;
    const r = rec(scanKey(p.name) || p.name, p.name);
    r.recordedAt ||= capturedAt(p.name);
    r.processedAt = p.processedAt || r.processedAt;
    r.processedSeen ||= nowIso;
    r.status = p.status;
    if (p.status.startsWith("ADDED")) r.addedSeen ||= nowIso;
    r.panoramas ??= p.panoramas;
    r.lastSeen = nowIso;
    r.gone = null;
  }
  // Only a complete read (every page) can say something is gone.
  const fullUp = Array.isArray(d.uploads) && (num(d.uploadsTotal) ?? uploads.length) <= uploads.length;
  const fullPr = (num(d.processedTotal) ?? processed.length) <= processed.length;
  if (fullUp && fullPr && !glitch) for (const r of Object.values(led)) if (r.lastSeen !== nowIso && !r.gone) r.gone = nowIso;
  store.details[name] = {
    id: str(d.id, 40) ?? prev?.id ?? null,
    readAt: new Date().toISOString(),
    tasks,
    processed,
    processedTotal: num(d.processedTotal) ?? processed.length,
    uploads: Array.isArray(d.uploads) ? uploads : prev?.uploads,
    uploadsTotal: Array.isArray(d.uploads) ? num(d.uploadsTotal) ?? uploads.length : prev?.uploadsTotal,
    bundles,
    unbundled: Array.isArray(d.bundles) ? num(d.unbundled) ?? 0 : prev?.unbundled,
    unbundledNames: Array.isArray(d.bundles) ? (Array.isArray(d.unbundledNames) ? (d.unbundledNames as unknown[]).slice(0, 200).map((x) => String(x).slice(0, 300)) : undefined) : prev?.unbundledNames,
    unbundledLoaded: Array.isArray(d.bundles)
      ? d.unbundledLoaded && typeof d.unbundledLoaded === "object"
        ? Object.fromEntries(
            Object.entries(d.unbundledLoaded as Record<string, unknown>)
              .slice(0, 200)
              .map(([k, v]) => [String(k).slice(0, 300), v === true ? true : v === false ? false : null])
          )
        : undefined
      : prev?.unbundledLoaded,
    bundleTasks: Array.isArray(d.bundleTasks) ? (d.bundleTasks as unknown[]).slice(0, 30).map((x) => String(x).slice(0, 200)) : prev?.bundleTasks || [],
    error: str(d.error, 200) ?? null,
    emptyReads,
  };
  const inst = (store.instance ||= {});
  const st = d.storage as { used?: unknown; total?: unknown } | undefined;
  if (st && st.used) inst.storage = { used: String(st.used).slice(0, 20), total: String(st.total).slice(0, 20) };
  const bal = d.balance as { used?: unknown; total?: unknown } | undefined;
  if (bal && num(bal.total)) inst.balance = { used: num(bal.used) || 0, total: num(bal.total) || 0 };
  const pano = d.panoramas as { used?: unknown; total?: unknown } | undefined;
  if (pano && num(pano.total)) inst.panoramas = { used: num(pano.used) || 0, total: num(pano.total) || 0 };
  inst.readAt = new Date().toISOString();
  if (batch) {
    if (!first && prev) batch.notes.push(...siteChanges(name, prev, store.details[name], known));
    return { ok: true };
  }
  await writeJson(FILE, store);
  recent = null;
  if (!first && prev) await notify(siteChanges(name, prev, store.details[name], known));
  return { ok: true };
}

// SyncHub: several sites at once: one read and one write of the store.
export async function saveIvionSiteBatch(list: unknown) {
  if (!Array.isArray(list) || !list.length) return { ok: true, sites: 0 };
  const batch = { store: await getIvionStore(), notes: [] as Parameters<typeof notify>[0] };
  let n = 0;
  for (const d of list.slice(0, 40)) {
    if (d && typeof d === "object" && (await saveIvionSite(d as Record<string, unknown>, batch)).ok) n++;
  }
  await writeJson(FILE, batch.store);
  recent = null;
  if (batch.notes.length) await notify(batch.notes);
  return { ok: true, sites: n };
}

const DONE_TASK = /^(FINISHED|FAILED|CANCEL+ED|ABORTED|ERROR|DONE|COMPLETED|SUCCESS|STOPPED)$/;

// What changed on a site since its last read, as notifications.
// "17 hours" / "32 minutes" / "2 days" → milliseconds.
function durationMs(d?: string | null) {
  const m = (d || "").match(/(\d+(?:\.\d+)?)\s*(second|minute|hour|day|week)/i);
  if (!m) return 0;
  return Number(m[1]) * ({ second: 1e3, minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5 } as Record<string, number>)[m[2].toLowerCase()];
}
const latestOf = (xs: (string | null | undefined)[]) => {
  const t = xs.map((x) => Date.parse(x || "")).filter(Number.isFinite);
  return t.length ? new Date(Math.max(...t)).toISOString() : null;
};

// Every note is dated with when it happened in IVION (upload recorded,
// processing started / finished, dataset processed), not when SyncHub saw it.
function siteChanges(
  site: string,
  a: IvSiteDetail,
  b: IvSiteDetail,
  known: { up: Set<string>; proc: Set<string> } = { up: new Set(), proc: new Set() }
): (Omit<Note, "id" | "at" | "seen"> & { at?: string | null })[] {
  const k = (n: string) => scanKey(n) || n;
  const out: (Omit<Note, "id" | "at" | "seen"> & { at?: string | null })[] = [];
  const base = { kind: "ivion" as const, href: "/ivion" };
  const prevTasks = new Map(a.tasks.map((t) => [t.name, t]));
  for (const t of b.tasks) {
    const p = prevTasks.get(t.name);
    if (!p && !DONE_TASK.test(t.status)) out.push({ ...base, at: t.startedAt, level: "info", title: `Processing started on ${site}`, body: `${t.name} · ${t.datasets ?? "?"} datasets${t.size ? ` · ${t.size}` : ""}`, key: `iv-task-${site}-${t.name}` });
    else if (p && !DONE_TASK.test(p.status) && DONE_TASK.test(t.status)) {
      const ok = t.status === "FINISHED" || t.status === "COMPLETED" || t.status === "SUCCESS" || t.status === "DONE";
      const end = t.startedAt && durationMs(t.duration) ? new Date(Date.parse(t.startedAt) + durationMs(t.duration)).toISOString() : null;
      out.push({ ...base, at: end, level: ok ? "success" : "error", title: `Processing ${ok ? "finished" : t.status.toLowerCase()} on ${site}`, body: `${t.name}${t.duration ? ` · took ${t.duration}` : ""}${t.failed ? ` · ${t.failed} failed` : ""}`, key: `iv-taskdone-${site}-${t.name}` });
    }
  }
  const prevProc = new Map(a.processed.map((x) => [x.name, x]));
  const newProc = b.processed.filter((x) => !prevProc.has(x.name) && !known.proc.has(k(x.name)));
  if (newProc.length) out.push({ ...base, at: latestOf(newProc.map((x) => x.processedAt)), level: "success", title: `${newProc.length} dataset${newProc.length === 1 ? "" : "s"} processed on ${site}`, body: listOf(newProc.map((x) => x.name.split(" ")[0])), key: `iv-proc-${site}-${newProc.map((x) => x.name).sort().join("|").slice(0, 120)}` });
  const nowAdded = b.processed.filter((x) => x.status.startsWith("ADDED") && prevProc.has(x.name) && !prevProc.get(x.name)!.status.startsWith("ADDED"));
  if (nowAdded.length) out.push({ ...base, level: "info", title: `${nowAdded.length} dataset${nowAdded.length === 1 ? "" : "s"} added to dataset management on ${site}`, body: listOf(nowAdded.map((x) => x.name.split(" ")[0])), key: `iv-added-${site}-${nowAdded.map((x) => x.name).sort().join("|").slice(0, 120)}` });
  if (a.uploads && b.uploads) {
    const prevUp = new Map(a.uploads.map((x) => [x.name, x]));
    const newUp = b.uploads.filter((x) => !prevUp.has(x.name) && !known.up.has(k(x.name)));
    // Dated when it was seen uploaded (now), not by its scan date; the scan date goes in the text.
    const scanned = latestOf(newUp.map((x) => x.recordedAt));
    if (newUp.length) out.push({ ...base, level: "info", title: `${newUp.length} dataset${newUp.length === 1 ? "" : "s"} uploaded to ${site}`, body: listOf(newUp.map((x) => x.name.split(" ")[0])) + (scanned ? ` · scanned ${new Date(scanned).toLocaleDateString("en-US", { timeZone: "Asia/Kolkata", month: "short", day: "numeric", year: "numeric" })}` : ""), key: `iv-up-${site}-${newUp.map((x) => x.name).sort().join("|").slice(0, 120)}` });
    const failed = b.uploads.filter((x) => /FAIL|ERROR|CORRUPT/.test(x.status) && !/FAIL|ERROR|CORRUPT/.test(prevUp.get(x.name)?.status || ""));
    if (failed.length) out.push({ ...base, level: "error", title: `Upload failed on ${site}`, body: listOf(failed.map((x) => x.name.split(" ")[0])), key: `iv-upfail-${site}-${failed.map((x) => x.name).join("|").slice(0, 120)}` });
  }
  if (a.bundles && b.bundles) {
    const was = new Map(a.bundles.map((x) => [x.name, x.loaded]));
    const unloadedNow = b.bundles.filter((x) => x.loaded === false && was.get(x.name) === true);
    const loadedNow = b.bundles.filter((x) => x.loaded === true && was.get(x.name) === false);
    if (unloadedNow.length) out.push({ ...base, level: "info", title: `Bundle unloaded on ${site}`, body: listOf(unloadedNow.map((x) => x.name)), key: `iv-unl-${site}-${unloadedNow.map((x) => x.name).join("|")}` });
    if (loadedNow.length) out.push({ ...base, level: "info", title: `Bundle loaded on ${site}`, body: listOf(loadedNow.map((x) => x.name)), key: `iv-ld-${site}-${loadedNow.map((x) => x.name).join("|")}` });
  }
  return out;
}

// SyncHub: IVION's sites usage page.
export async function saveIvionUsage(u: Record<string, unknown>) {
  const store = await getIvionStore();
  const prev = store.usage;
  if (typeof u.error === "string") {
    store.usage = { ...(prev || { sites: {}, readAt: new Date().toISOString() }), error: u.error.slice(0, 200) };
    await writeJson(FILE, store);
  recent = null;
    return { ok: false };
  }
  const sites: Record<string, { panoramas: number; storage: string }> = {};
  for (const x of (Array.isArray(u.sites) ? u.sites : []).slice(0, 3000) as Record<string, unknown>[]) {
    const name = str(x?.name, 200)?.trim();
    if (name) sites[name] = { panoramas: num(x.panoramas) || 0, storage: str(x.storage, 20) || "" };
  }
  const pano = u.panoramas as { used?: unknown; total?: unknown } | null;
  const users = u.users as { used?: unknown; total?: unknown } | null;
  store.usage = {
    readAt: new Date().toISOString(),
    plan: str(u.plan, 80) ?? null,
    instanceStorage: str(u.instanceStorage, 20) ?? null,
    panoramas: pano && num(pano.total) ? { used: num(pano.used) || 0, total: num(pano.total) || 0 } : null,
    users: users && num(users.total) ? { used: num(users.used) || 0, total: num(users.total) || 0 } : null,
    sites,
    error: null,
  };
  if (store.usage.panoramas) (store.instance ||= {}).panoramas = store.usage.panoramas;
  await writeJson(FILE, store);
  recent = null;
  // A site going live (bundle loaded) or being unloaded.
  if (prev && Object.keys(prev.sites || {}).length) {
    const notes: Omit<Note, "id" | "at">[] = [];
    for (const [name, now] of Object.entries(sites)) {
      const was = prev.sites[name];
      if (!was) continue;
      if (was.panoramas === 0 && now.panoramas > 0)
        notes.push({ kind: "ivion", level: "success", title: `${name} is live`, body: `${now.panoramas} panoramas loaded`, href: "/ivion", key: `iv-live-${name}-${now.panoramas}` });
      else if (was.panoramas > 0 && now.panoramas === 0)
        notes.push({ kind: "ivion", level: "info", title: `${name} unloaded`, body: `${was.panoramas} panoramas freed · ${now.storage} still stored`, href: "/ivion", key: `iv-unloaded-${name}-${was.panoramas}` });
    }
    await notify(notes);
  }
  return { ok: true };
}

export async function saveIvionScan(scan: Record<string, unknown>) {
  const store = await getIvionStore();
  store.scan = {
    startedAt: iso(scan.startedAt) || store.scan?.startedAt,
    finishedAt: iso(scan.finishedAt) || undefined,
    done: num(scan.done),
    total: num(scan.total),
    kind: scan.kind === "busy" ? "busy" : "full",
  };
  if (store.scan.kind === "full" && store.scan.finishedAt)
    await notify([{ kind: "sync", level: "info", title: "IVION read finished", body: `${store.scan.total ?? "?"} sites read`, href: "/ivion", key: `iv-scan-${store.scan.finishedAt}` }]);
  if (store.scan.kind === "full" && store.scan.finishedAt && store.refreshAt && store.scan.startedAt && store.refreshAt < store.scan.startedAt) {
    store.refreshAt = null;
    await writeJson(REFRESH_FILE, { refreshAt: null });
  }
  await writeJson(FILE, store);
  recent = null;
  return { ok: true };
}

export async function requestIvionRefresh() {
  const store = await getIvionStore();
  store.refreshAt = new Date().toISOString();
  await writeJson(FILE, store);
  await writeJson(REFRESH_FILE, { refreshAt: store.refreshAt });
  recent = null;
}

// "Refresh now" kept in a tiny file of its own, so SyncHub's regular check-in
// can tell it without reading the whole IVION store.
const REFRESH_FILE = "ivion-refresh.json";
export async function ivionRefreshAsked(): Promise<string | null> {
  const r = await readJson<{ refreshAt?: string | null }>(REFRESH_FILE, {});
  return r.refreshAt || null;
}

export async function setIvionHandover(site: string, field: keyof IvHandover, on: boolean) {
  const store = await getIvionStore();
  const h = ((store.handover ||= {})[site] ||= {});
  h[field] = on ? new Date().toISOString() : null;
  await writeJson(FILE, store);
  recent = null;
}

export async function setIvionLink(site: string, no: string | null) {
  const store = await getIvionStore();
  if (no === null) delete store.links[site];
  else store.links[site] = no;
  await writeJson(FILE, store);
  recent = null;
}

// ---------------------------------------------------------------------------
// Linking IVION sites to Tijori projects
// ---------------------------------------------------------------------------

export type IvLink = { no: string; name?: string; client?: string; how: "you" | "number" | "dataset" | "code" | "name"; sure: boolean } | null;

const STOP = new Set(
  "the of and at a an to in on for llc inc ltd co corp company st street ave avenue rd road dr drive blvd bldg building suite fl floor temp tw scan scanned site new office".split(" ")
);
const words = (s: string) =>
  (s || "")
    .toLowerCase()
    .replace(/&/g, " ")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w));

type TP = { no: string; name?: string; client?: string };

export function linkSite(site: IvSite, detail: IvSiteDetail | undefined, projects: TP[], manual?: string | null): IvLink {
  const byNo = new Map(projects.map((p) => [p.no, p]));
  const pick = (no: string, how: NonNullable<IvLink>["how"], sure: boolean): IvLink => {
    const p = byNo.get(no);
    return p ? { no, name: p.name, client: p.client, how, sure } : null;
  };
  if (manual) return pick(manual, "you", true) || { no: manual, how: "you", sure: true };

  // 1. A project number in the site's name or description: "P797", "P-591", "P459.1".
  const text = `${site.name} ${site.description || ""}`;
  for (const m of text.matchAll(/\bP\s?-?(\d{3,4})(?:[.-](\d{1,2}))?\b/gi)) {
    const sub = m[2] ? `${m[1]}-${m[2]}` : null;
    const r = (sub && pick(sub, "number", true)) || pick(m[1], "number", true);
    if (r) return r;
  }
  // 2. Project numbers inside dataset names: "VLX_769-40_fl1", "VLX_p76940_FL1".
  const counts = new Map<string, number>();
  for (const d of detail?.processed || []) {
    for (const m of d.name.matchAll(/(?:^|_)p?(\d{3})-(\d{1,2})(?=_)/gi)) counts.set(`${m[1]}-${m[2]}`, (counts.get(`${m[1]}-${m[2]}`) || 0) + 1);
    for (const m of d.name.matchAll(/(?:^|_)p(\d{3})(\d{2})?(?=_)/gi)) {
      const k = m[2] && byNo.has(`${m[1]}-${m[2]}`) ? `${m[1]}-${m[2]}` : m[1];
      counts.set(k, (counts.get(k) || 0) + 1);
    }
  }
  const best = [...counts.entries()].filter(([k]) => byNo.has(k)).sort((a, b) => b[1] - a[1])[0];
  if (best) return pick(best[0], "dataset", true);

  // 3. A site code (MA22, FL12, SC14, UT07, NC17…) that names a Tijori project.
  for (const m of site.name.matchAll(/\b([A-Z]{2})\s?-?(\d{2})\b/g)) {
    const re = new RegExp(`\\b${m[1]}\\s?-?${m[2]}\\b`, "i");
    const hits = projects.filter((p) => re.test(p.name || ""));
    if (hits.length) {
      const sub = hits.find((h) => h.no.includes("-")) || hits[0];
      return pick(sub.no, "code", hits.length === 1);
    }
  }

  // 4. Name and address words in common. The site's own name, description,
  // bundle names and dataset names are all used ("SIBS.Evanslab" finds
  // "SIBS-Evans Lab & Campus"); a shared street number counts most.
  const extra = [...(detail?.bundles || []).map((b) => b.name), ...(detail?.processed || []).slice(0, 5).map((d) => d.name)].join(" ");
  // Dates, times, scanner serials and version stamps are not names: "12.17.26",
  // "2026-12-16_23.33.18", "G11-0194", "261028v17", "VLX 3". Left in, their
  // numbers matched projects with numbers in their names (P773 "Flr 8, 11,
  // 12, 14, 26, 30" took Edge and LPL sites).
  const noStamps = (v: string) =>
    v
      .replace(/\b\d{4}-\d{2}-\d{2}(?:[_ T]\d{2}[.:]\d{2}[.:]\d{2})?(?:_\w+)?/g, " ")
      .replace(/\b\d{1,2}[._-]\d{1,2}[._-]\d{2,4}\b/g, " ")
      .replace(/\b\d{2}[.:]\d{2}[.:]\d{2}\b/g, " ")
      .replace(/\b[a-z]\d{2}-\d{4}\b/gi, " ")
      .replace(/\b\d{6}v\d+\b/gi, " ")
      .replace(/\bv\d+\b/gi, " ")
      .replace(/\b(vlx|revo|blk\w*)\s*\d*\b/gi, " ");
  const all = noStamps(`${text} ${extra}`);
  const sWords = new Set(words(all));
  const compact = all.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const ranked: { p: TP; score: number; hits: number; numHit: boolean }[] = [];
  for (const p of projects) {
    const pw = [...new Set(words(`${p.name || ""} ${p.client || ""}`))].filter((w) => (/^\d+$/.test(w) ? w.length >= 2 : w.length >= 3));
    if (!pw.length) continue;
    let hits = 0;
    let wordHits = 0;
    let numHit = false;
    for (const w of pw) {
      if (/^\d+$/.test(w)) {
        if (sWords.has(w)) {
          hits++;
          numHit = true;
        }
      } else if (sWords.has(w) || (w.length >= 4 && compact.includes(w))) {
        hits++;
        wordHits++;
      }
    }
    // Numbers alone never link a site: a word of the name has to match too.
    if (hits < 2 || !wordHits) continue;
    ranked.push({ p, hits, numHit, score: hits / pw.length + (numHit ? 0.3 : 0) });
  }
  ranked.sort((x, y) => y.score - x.score || y.hits - x.hits);
  const [first, second] = ranked;
  if (first && first.score >= 0.5) {
    const clear = !second || first.score - second.score >= 0.2;
    return pick(first.p.no, "name", clear && (first.numHit || first.hits >= 3));
  }
  return null;
}

// Capture time in a NavVis dataset name: "..._12.8.26 2026-12-09_00.22.55_259 VLX 2".
// It is the scanner's local time, shown as written.
function capturedAt(name: string): string | null {
  const m = name.match(/(\d{4})-(\d{2})-(\d{2})_(\d{2})\.(\d{2})\.(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : null;
}

// One scan has different names in different IVION lists, e.g.
//   upload:            "VLX_p699_fl7_7.13.26 2026-07-13_15.13.16 VLX 2"
//   processing task:   "2026-07-13_15.13.16_f43 2026-07-13_15.13.16_f43 VLX 2"
//   processed:         "VLX_p699_fl7_7.13.26 2026-07-13_15.13.16_f43 VLX 2"
// What they all share is the scan's capture time, so that is the key.
export function scanKey(name: string): string | null {
  const m = name.match(/(\d{4}-\d{2}-\d{2}_\d{2}\.\d{2}\.\d{2})/);
  return m ? m[1] : null;
}

// Records stored under older keys (name|time) are merged into one record per
// scan: upload facts from the upload record, processing facts from the
// processed one; the upload's readable name is kept.
export function mergeLedger(led: Record<string, IvRecord>): Record<string, IvRecord> {
  const out: Record<string, IvRecord> = {};
  const earliest = (a?: string | null, b?: string | null) => (a === "initial" || b === "initial" ? "initial" : !a ? b : !b ? a : a < b ? a : b);
  const latest = (a?: string | null, b?: string | null) => (!a ? b : !b ? a : a > b ? a : b);
  for (const r of Object.values(led)) {
    const k = scanKey(r.name) || r.key;
    const o = out[k];
    if (!o) {
      out[k] = { ...r, key: k };
      continue;
    }
    const up = o.uploadedSeen || o.uploadStatus !== undefined ? o : r; // the one from the upload list
    out[k] = {
      ...o,
      ...r,
      key: k,
      name: up.uploadedSeen ? up.name : o.name,
      firstSeen: earliest(o.firstSeen, r.firstSeen) || o.firstSeen,
      lastSeen: latest(o.lastSeen, r.lastSeen) || o.lastSeen,
      recordedAt: o.recordedAt || r.recordedAt,
      uploadStatus: o.uploadStatus ?? r.uploadStatus,
      uploadedSeen: earliest(o.uploadedSeen, r.uploadedSeen),
      uploadCompleteAt: o.uploadCompleteAt || r.uploadCompleteAt,
      processedAt: o.processedAt || r.processedAt,
      processedSeen: earliest(o.processedSeen, r.processedSeen),
      status: o.status || r.status,
      addedSeen: earliest(o.addedSeen, r.addedSeen),
      panoramas: o.panoramas ?? r.panoramas,
      gone: o.gone && r.gone ? latest(o.gone, r.gone) : null,
    };
  }
  return out;
}

// Everything the IVION page shows.
export async function buildIvion() {
  // Pages only read: the copy read in the last 30 s does.
  const [store, tj] = await Promise.all([getIvionStoreRecent(30_000), getTijoriStore()]);
  const projects: TP[] = tj.projects.map((p) => ({ no: p.no, name: p.name, client: p.client }));
  // Sub-projects only in the Production Tracker are added too.
  for (const r of [...tj.rows, ...tj.archiveRows]) if (!projects.some((p) => p.no === r.no)) projects.push({ no: r.no, name: r.name, client: r.client });

  const sites = Object.values(store.sites)
    .filter((s) => !s.gone)
    .map((s) => {
      const d = store.details[s.name];
      const seen = store.seen?.[s.name];
      const detail = d
        ? {
            ...d,
            tasks: d.tasks.map((t) => ({ ...t, firstSeen: seen?.tasks[t.name] || null })),
            processed: d.processed.map((p) => ({ ...p, firstSeen: seen?.datasets[p.name] || null, capturedAt: capturedAt(p.name) })),
            uploads: (d.uploads || []).map((u) => ({
              ...u,
              firstSeen: seen?.uploads?.[u.name] || null,
              processed: d.processed.some((p) => scanKey(p.name) && scanKey(p.name) === scanKey(u.name)),
            })),
          }
        : null;
      const ledger = Object.values(mergeLedger(store.ledger?.[s.name] || {})).sort((a, b) => (b.recordedAt || "").localeCompare(a.recordedAt || ""));
      return { ...s, detail, ledger, handover: store.handover?.[s.name] || {}, link: linkSite(s, d, projects, store.links[s.name]) };
    });
  return {
    sitesReadAt: store.sitesReadAt,
    scan: store.scan || null,
    refreshAt: store.refreshAt || null,
    instance: store.instance || null,
    sites,
    usage: store.usage || null,
    projects: projects.map((p) => ({ no: p.no, name: p.name, client: p.client })),
  };
}

// Which IVION sites SyncHub reads at 06:00 and 20:00 IST (not all of them):
//  - sites of projects that are "Awaiting Data" in Tijori (Projects page or
//    Production Tracker), where new scans are expected;
//  - sites not linked to a project that are new (first seen in the last 14
//    days) or never read, so new data shows on top of the IVION page;
//  - sites never read at all, and sites with a processing task running.
export async function ivionReadPlan(): Promise<{ sites: string[]; awaiting: number }> {
  const [data, tj] = await Promise.all([buildIvion(), getTijoriStore()]);
  const waiting = new Set<string>();
  for (const p of tj.projects) if (/awaiting/i.test(p.status || "")) waiting.add(p.no);
  for (const r of tj.rows) if (/awaiting/i.test(r.status || "")) waiting.add(r.no);
  const now = Date.now();
  const recent = (iso?: string) => !!iso && iso !== "initial" && now - Date.parse(iso) < 14 * 86400000;
  const out = new Set<string>();
  for (const s of data.sites) {
    const running = (s.detail?.tasks || []).some((t) => t.status && !DONE_T.test(t.status));
    if (!s.detail || running) out.add(s.name);
    else if (s.link?.no && waiting.has(s.link.no)) out.add(s.name);
    else if (!s.link && recent(s.firstSeen)) out.add(s.name);
  }
  return { sites: [...out], awaiting: waiting.size };
}

// ---------------------------------------------------------------------------
// One line per IVION site for other pages (Time Tracking): live or not, and
// what is waiting. Same rules as the IVION page.
// ---------------------------------------------------------------------------
const DONE_T = /^(FINISHED|FAILED|CANCEL+ED|ABORTED|ERROR|DONE|COMPLETED|SUCCESS|STOPPED)$/;
// Same key as scanKey: the scan's capture time (names differ between lists).
const keyOf = (n: string) => scanKey(n || "") || (n || "").toLowerCase().trim();
export type IvSiteSummary = {
  site: string;
  live: "live" | "unloaded" | "empty" | "unknown";
  panoramas: number;
  storage: string;
  processing: number; // tasks running
  uploading: number;
  ready: number; // uploaded, in no task
  toDownload: number; // processed, not added
  toAlign: number; // in dataset management, no bundle
};
export function summarizeSite(
  name: string,
  detail: IvSiteDetail | undefined,
  ledger: IvRecord[],
  usage: IvionStore["usage"] | undefined
): IvSiteSummary {
  const u = usage?.sites?.[name];
  const live = !u ? "unknown" : u.panoramas > 0 ? "live" : /[1-9]/.test(u.storage) ? "unloaded" : "empty";
  const tasks = detail?.tasks || [];
  const known = tasks.some((t) => t.datasetNames);
  const unb = new Set((detail?.unbundledNames || []).map(keyOf));
  const out: IvSiteSummary = { site: name, live, panoramas: u?.panoramas || 0, storage: u?.storage || "", processing: tasks.filter((t) => t.status && !DONE_T.test(t.status)).length, uploading: 0, ready: 0, toDownload: 0, toAlign: 0 };
  for (const r of ledger.filter((x) => !x.gone)) {
    const k = keyOf(r.name);
    if (r.processedAt || r.status) {
      if (!(r.status || "").startsWith("ADDED")) out.toDownload++;
      else if (unb.has(k)) out.toAlign++;
    } else if (/INCOMPLETE|VALIDAT|UPLOADING|PENDING/.test((r.uploadStatus || "").toUpperCase())) out.uploading++;
    else if (known ? !tasks.some((t) => (t.datasetNames || []).some((n) => keyOf(n) === k)) : !out.processing) out.ready++;
  }
  return out;
}

// Project number → its IVION sites (for the Time Tracking page).
export async function ivionByProject() {
  const data = await buildIvion();
  const store = await getIvionStoreRecent(30_000);
  const map: Record<string, IvSiteSummary[]> = {};
  for (const s of data.sites) {
    if (!s.link?.no) continue;
    (map[s.link.no] ||= []).push(summarizeSite(s.name, store.details[s.name], Object.values(mergeLedger(store.ledger?.[s.name] || {})), store.usage));
  }
  return map;
}


// Alerts made before the fix above, when a panel that did not load made old
// scans look new: "8 datasets uploaded to X" although the dashboard already
// knew those scans for a long time. Hidden from the bell and the To-do list.
export function isStaleIvionNote(n: Note, store: IvionStore | null): boolean {
  if (!store || n.kind !== "ivion") return false;
  const m = /^\d+ datasets? (uploaded to|processed on) (.+)$/.exec(n.title);
  if (!m) return false;
  const led = Object.values(mergeLedger(store.ledger?.[m[2]] || {}));
  if (!led.length) return false;
  const names = (n.body || "").split(" · ")[0].replace(/ and \d+ more$/, "").split(", ").map((x) => x.trim()).filter(Boolean);
  if (!names.length) return false;
  const at = Date.parse(n.at) - 2 * 3_600_000;
  const before = (iso?: string | null) => iso === "initial" || (!!iso && Date.parse(iso) < at);
  return names.every((nm) => {
    const recs = led.filter((r) => r.name.startsWith(nm + " ") || r.name === nm);
    if (!recs.length) return false;
    return recs.every((r) => (m[1] === "uploaded to" ? before(r.firstSeen) || before(r.uploadedSeen) : before(r.processedSeen)));
  });
}
