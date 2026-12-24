import { notify } from "@/lib/notifications";
import { readJson, writeJson } from "@/lib/synchub-store";

// Time Tracking = Tijori Production Tracker (status, team, deliverables)
// checked against each project's "Time Tracker" Excel file in Teams/SharePoint.
// SyncHub reads both with your signed-in browser and sends summaries here.
// Stored as JSON in the private "synchub" Storage bucket (no SQL needed).

export type TijoriRow = {
  no: string;
  added?: string;
  client?: string;
  name?: string;
  platforms?: string[];
  status?: string;
  target?: string;
  planned?: string;
  lastProduction?: string;
  lastDelivered?: string;
  deliveredOf?: string;
  pm?: string;
  arch?: string;
  mep?: string;
  qc?: string;
};

export type TijoriDetail = {
  no: string;
  readAt?: string;
  team?: { pm?: string[]; arch?: string[]; mep?: string[]; qc?: string[] };
  approxArea?: string;
  archEmdInterior?: string;
  archEmdExterior?: string;
  mepEmd?: string;
  mepTier?: string;
  deliverables?: string[];
  deliverablesNotes?: string;
};

export type TrackerSheet = {
  name: string;
  title?: string | null;
  hours: number;
  people: Record<string, number>;
  lastEntry?: string | null;
  daysLogged?: number;
  filled: boolean;
};

export type TrackerFile = {
  path: string; // full URL of the file (unique id)
  webUrl?: string;
  file?: string;
  site?: string;
  modified?: string;
  modifiedBy?: string;
  areaSf?: number | null;
  areaRaw?: string | null;
  tier?: string | null;
  sheets?: TrackerSheet[];
  readAt?: string;
  error?: string | null;
};

// A row from Tijori's Projects page (every project, including ones that never
// reached the Production Tracker).
export type TijoriProject = {
  no: string;
  name?: string;
  client?: string;
  category?: string;
  added?: string;
  target?: string;
  delivered?: string;
  status?: string;
};

type TijoriStore = {
  updatedAt?: string;
  rows: TijoriRow[]; // Production Tracker, Active tab
  archiveRows: TijoriRow[]; // Production Tracker, Archive tab
  projects: TijoriProject[]; // Projects page
  projectsUpdatedAt?: string;
  details: Record<string, TijoriDetail>;
};

type TrackerStore = {
  updatedAt?: string;
  // From Teams: active team names, and (SyncHub 0.7.2+) archived ones.
  activeTeams?: { names: string[]; archived?: string[] | null; readAt: string };
  lastScanAt?: string;
  scan?: { found?: number; read?: number; failed?: number; pending?: number };
  trackers: Record<string, TrackerFile>;
};

const TIJORI_FILE = "tt-tijori.json";
const TRACKER_FILE = "tt-trackers.json";

export async function getTijoriStore(): Promise<TijoriStore> {
  const s = await readJson<Partial<TijoriStore>>(TIJORI_FILE, {});
  return {
    updatedAt: s.updatedAt,
    rows: s.rows || [],
    archiveRows: s.archiveRows || [],
    projects: s.projects || [],
    projectsUpdatedAt: s.projectsUpdatedAt,
    details: s.details || {},
  };
}

export async function getTrackerStore(): Promise<TrackerStore> {
  const s = await readJson<Partial<TrackerStore>>(TRACKER_FILE, {});
  return { ...s, trackers: s.trackers || {} };
}

const str = (v: unknown, max = 400) =>
  typeof v === "string" ? v.slice(0, max).trim() : undefined;
const strList = (v: unknown, n = 40) =>
  Array.isArray(v) ? v.map((x) => str(x, 200)).filter(Boolean).slice(0, n) as string[] : [];

function cleanRows(rowsIn: unknown[]): TijoriRow[] {
  return rowsIn
      .filter((r: any) => r && typeof r.no === "string" && r.no.trim())
      .slice(0, 3000)
      .map((r: any) => ({
        no: String(r.no).replace(/^#/, "").trim(),
        added: str(r.added, 40),
        client: str(r.client, 200),
        name: str(r.name, 300),
        platforms: strList(r.platforms, 10),
        status: str(r.status, 60),
        target: str(r.target, 40),
        planned: str(r.planned, 40),
        lastProduction: str(r.lastProduction, 40),
        lastDelivered: str(r.lastDelivered, 40),
        deliveredOf: str(r.deliveredOf, 40),
        pm: str(r.pm, 120),
        arch: str(r.arch, 120),
        mep: str(r.mep, 120),
        qc: str(r.qc, 120),
      }));
}

// merge: only some projects were read (SyncHub's "newly added" check): they
// are added or updated, every other project is kept as it is.
export async function saveProjects(projectsIn: unknown, merge = false) {
  const store = await getTijoriStore();
  const before = new Map(store.projects.map((p) => [p.no, p]));
  if (Array.isArray(projectsIn) && projectsIn.length) {
    const read = projectsIn
      .filter((p: any) => p && typeof p.project_no === "string" && p.project_no.trim())
      .slice(0, 5000)
      .map((p: any) => ({
        no: String(p.project_no).replace(/^#/, "").trim(),
        name: str(p.project_name, 300),
        client: str(p.client, 200),
        category: str(p.category, 120),
        added: str(p.added, 40),
        target: str(p.target, 40),
        delivered: str(p.delivered, 40),
        status: str(p.tijori_status, 60),
      }));
    if (merge) {
      const byNo = new Map(store.projects.map((p) => [p.no, p]));
      for (const p of read) byNo.set(p.no, p);
      store.projects = [...byNo.values()];
    } else store.projects = read;
    store.projectsUpdatedAt = new Date().toISOString();
    await writeJson(TIJORI_FILE, store);
    // New projects and status changes (not on the very first read).
    if (before.size) {
      const notes: Parameters<typeof notify>[0] = [];
      for (const p of read) {
        const was = before.get(p.no);
        if (!was)
          notes.push({ kind: "tijori", level: "info", title: `New project in Tijori: #${p.no} ${p.name || ""}`.trim(), body: [p.client, p.category, p.status].filter(Boolean).join(" · ") || undefined, href: "/time-tracking", key: `tj-new-${p.no}` });
        else if ((was.status || "") !== (p.status || "") && p.status)
          notes.push({ kind: "tijori", level: "info", title: `#${p.no} is now ${p.status}`, body: `${p.name || ""}${was.status ? ` · was ${was.status}` : ""}`, href: "/time-tracking", key: `tj-st-${p.no}-${p.status}` });
      }
      // A bulk change (e.g. a re-import) is one note, not hundreds.
      if (notes.length > 25) await notify([{ kind: "tijori", level: "info", title: `${notes.length} project changes in Tijori`, href: "/time-tracking", key: `tj-bulk-${store.projectsUpdatedAt.slice(0, 13)}` }]);
      else await notify(notes);
    }
  }
  return { projects: store.projects.length };
}

export async function saveTijori(rowsIn: unknown, detailsIn: unknown, archiveIn?: unknown) {
  const store = await getTijoriStore();
  if (Array.isArray(rowsIn) && rowsIn.length) store.rows = cleanRows(rowsIn);
  if (Array.isArray(archiveIn) && archiveIn.length) store.archiveRows = cleanRows(archiveIn);
  if (Array.isArray(detailsIn)) {
    for (const d of detailsIn) {
      if (!d || typeof d.no !== "string") continue;
      const no = d.no.replace(/^#/, "").trim();
      store.details[no] = {
        no,
        readAt: new Date().toISOString(),
        team: {
          pm: strList(d.team?.pm, 10),
          arch: strList(d.team?.arch, 10),
          mep: strList(d.team?.mep, 10),
          qc: strList(d.team?.qc, 10),
        },
        approxArea: str(d.approxArea, 60),
        archEmdInterior: str(d.archEmdInterior, 60),
        archEmdExterior: str(d.archEmdExterior, 60),
        mepEmd: str(d.mepEmd, 60),
        mepTier: str(d.mepTier, 80),
        deliverables: strList(d.deliverables, 60),
        deliverablesNotes: str(d.deliverablesNotes, 3000),
      };
    }
  }
  store.updatedAt = new Date().toISOString();
  await writeJson(TIJORI_FILE, store);
  return {
    rows: store.rows.length,
    archive: store.archiveRows.length,
    details: Object.keys(store.details).length,
  };
}

function cleanSheet(s: any): TrackerSheet | null {
  if (!s || typeof s.name !== "string") return null;
  const people: Record<string, number> = {};
  if (s.people && typeof s.people === "object") {
    for (const [k, v] of Object.entries(s.people).slice(0, 80)) {
      const n = Number(v);
      if (k && Number.isFinite(n)) people[k.slice(0, 80)] = Math.round(n * 100) / 100;
    }
  }
  const hours = Number(s.hours) || 0;
  return {
    name: s.name.slice(0, 80),
    title: str(s.title, 300) ?? null,
    hours: Math.round(hours * 100) / 100,
    people,
    lastEntry: str(s.lastEntry, 10) ?? null,
    daysLogged: Number(s.daysLogged) || 0,
    filled: hours > 0,
  };
}

export async function saveTrackers(
  trackersIn: unknown,
  present: unknown,
  scan: unknown
) {
  const store = await getTrackerStore();
  if (Array.isArray(trackersIn)) {
    for (const t of trackersIn.slice(0, 500)) {
      if (!t || typeof t.path !== "string") continue;
      const prev = store.trackers[t.path];
      const sheets = Array.isArray(t.sheets)
        ? (t.sheets.map(cleanSheet).filter(Boolean) as TrackerSheet[])
        : prev?.sheets;
      store.trackers[t.path] = {
        path: t.path,
        webUrl: str(t.webUrl, 500),
        file: str(t.file, 300),
        site: str(t.site, 300),
        modified: str(t.modified, 40),
        modifiedBy: str(t.modifiedBy, 120),
        areaSf: typeof t.areaSf === "number" && t.areaSf > 0 ? Math.round(t.areaSf) : null,
        areaRaw: str(t.areaRaw, 80) ?? null,
        tier: str(t.tier, 80) ?? null,
        sheets: t.error && prev?.sheets ? prev.sheets : sheets,
        readAt: new Date().toISOString(),
        error: str(t.error, 300) ?? null,
      };
    }
  }
  // After a full search, forget files that no longer exist.
  if (Array.isArray(present) && present.length) {
    const keep = new Set(present.filter((p) => typeof p === "string"));
    for (const k of Object.keys(store.trackers)) if (!keep.has(k)) delete store.trackers[k];
  }
  if (scan && typeof scan === "object") {
    const sc = scan as Record<string, unknown>;
    store.scan = {
      found: Number(sc.found) || 0,
      read: Number(sc.read) || 0,
      failed: Number(sc.failed) || 0,
      pending: Number(sc.pending) || 0,
    };
    store.lastScanAt = new Date().toISOString();
  }
  store.updatedAt = new Date().toISOString();
  await writeJson(TRACKER_FILE, store);
  return { trackers: Object.keys(store.trackers).length };
}

// Team names compared loosely (case, spaces).
const teamKey = (n: string) => n.toLowerCase().replace(/\s+/g, " ").trim();

export async function saveTeams(namesIn: unknown, archivedIn?: unknown) {
  if (!Array.isArray(namesIn) || namesIn.length === 0) return { teams: 0 };
  const store = await getTrackerStore();
  const clean = (v: unknown[]) => v.map((n) => str(n, 200)).filter(Boolean).slice(0, 3000) as string[];
  const archived = Array.isArray(archivedIn) ? clean(archivedIn) : null;
  const archivedKey = new Set((archived || []).map(teamKey));
  store.activeTeams = {
    names: clean(namesIn).filter((n) => !archivedKey.has(teamKey(n))),
    archived,
    readAt: new Date().toISOString(),
  };
  await writeJson(TRACKER_FILE, store);
  return { teams: store.activeTeams.names.length };
}

// ---------------------------------------------------------------------------
// Building the Time Tracking view
// ---------------------------------------------------------------------------

export const SHEET_KEYS = ["pc", "arch", "mep", "dwg", "pdf", "qc"] as const;
export type SheetKey = (typeof SHEET_KEYS)[number];
export const SHEET_LABEL: Record<SheetKey, string> = {
  pc: "PC Align",
  arch: "Arch",
  mep: "MEP",
  dwg: "DWG",
  pdf: "PDF",
  qc: "QC",
};

function sheetKeyOf(name: string): SheetKey | null {
  const n = name.toLowerCase();
  if (/alignment|\bpc\b/.test(n)) return "pc";
  if (/arch/.test(n)) return "arch";
  if (/mep/.test(n)) return "mep";
  if (/dwg|cad/.test(n)) return "dwg";
  if (/pdf/.test(n)) return "pdf";
  if (/\bqc\b|quality/.test(n)) return "qc";
  return null;
}

const ACTIVE = ["in production", "production done", "delivered", "completed", "overdue"];
const STALE_DAYS = 14;

const assigned = (v?: string) =>
  !!v && v !== "—" && v !== "-" && !/unassigned/i.test(v);

const normNo = (s: string) => s.replace(/\./g, "-").replace(/^#/, "").trim();

// Site code like "SC14" used for Edge Inference sub-projects.
function codeOf(s?: string | null): string | null {
  if (!s) return null;
  const m = /\b([A-Z]{2,4})\s?-?\s?(\d{1,3})\b/.exec(s);
  return m ? (m[1] + m[2]).toUpperCase() : null;
}

function trackerIdentity(t: TrackerFile) {
  const seg = decodeURIComponent((t.webUrl || "").split("/").filter(Boolean).pop() || "");
  const fromSite = /^P-(\d{3,4}(?:[.-]\d+)?)/i.exec(seg)?.[1];
  const fromFile = /time\s*tracker\s*#?\s*(\d{3,4}(?:[.-]\d+)?)/i.exec(t.file || "")?.[1];
  const no = fromFile ? normNo(fromFile) : fromSite ? normNo(fromSite) : null;
  const fileBase = (t.file || "").replace(/\.xlsx?$/i, "").replace(/time\s*tracker/i, "");
  const code =
    codeOf(fileBase) ||
    codeOf(/^P-\d+-.*?-(\d+)\.([A-Za-z]{2,4}\d{1,3})/.exec(seg)?.[2] || null);
  return { no, code };
}

export type SheetView = {
  key: SheetKey;
  state: "ok" | "miss" | "na" | "extra" | "absent";
  hours: number;
  people: Record<string, number>;
  lastEntry?: string | null;
  daysLogged?: number;
  why?: string;
};

export type ProjectView = {
  no: string;
  parent?: string | null;
  name?: string;
  client?: string;
  status?: string;
  projectStatus?: string; // status on Tijori's Projects page
  source: "active" | "archive" | "projects";
  teamKnown: boolean;
  category?: string;
  added?: string;
  target?: string;
  deliveredOn?: string;
  platforms?: string[];
  team: { arch?: string; mep?: string; qc?: string; pm?: string };
  tijoriArea?: string;
  deliverables?: string[];
  deliverablesNotes?: string;
  tracker?: {
    file?: string;
    path: string;
    modified?: string;
    modifiedBy?: string;
    areaSf?: number | null;
    tier?: string | null;
    error?: string | null;
    others: number;
    shared?: boolean;
    teamState: TeamState;
  } | null;
  sheets: SheetView[];
  totalHours: number;
  lastEntry?: string | null;
  evaluated: boolean; // status is one where the tracker should be filled
  pendingRead?: boolean; // no tracker matched yet, but trackers are still being read
  issues: string[];
  stale: boolean;
  complete: boolean;
  // The project's own team in Teams (P-<number>-…): active, archived, or no
  // team found. Sub-projects (769-36) go by the parent's team (P-769-…).
  teamState: ProjectTeamState;
  // The active team's name in Teams (the parent's team for a sub-project).
  teamName?: string;
};

export type ProjectTeamState = "active" | "archived" | "none" | "unknown";

// "P-517-1-SGH-Sumner…" → "517-1"; "P-769-Edge Inference…" → "769".
function teamNumber(name: string): string | null {
  const m = /^\s*P\s*-?\s*(\d+(?:-\d+(?=\s*-|\s*$))?)/i.exec(name);
  return m ? m[1] : null;
}

function projectTeamStateOf(
  no: string,
  teams: { active: Set<string>; archived: Set<string> | null } | null
): ProjectTeamState {
  if (!teams) return "unknown";
  const parent = no.split("-")[0];
  // The project's own team first (769-36's own team), then the parent's (769).
  for (const n of no === parent ? [no] : [no, parent]) {
    if (teams.active.has(n)) return "active";
    if (teams.archived?.has(n)) return "archived";
  }
  if (!teams.archived) return "archived"; // older SyncHub: only active teams known
  return "none";
}

export type TeamState = "active" | "archived" | "onedrive" | "unknown";

const squash = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");

// Is the tracker in an active team, an archived team, or someone's OneDrive?
// A team site's address starts with the team name (channel sites add the
// channel name after it), so "P-796- Nelson- 12 Oak Park Dr" matches
// /sites/P-796-Nelson-12OakParkDr-ModelingandQC.
function teamStateOf(t: TrackerFile, active: string[] | null, archived: string[] = []): TeamState {
  const url = t.webUrl || t.path || "";
  if (/-my\.sharepoint\.com/i.test(url) || /\/personal\//i.test(url)) return "onedrive";
  if (!active) return "unknown";
  const seg = squash(decodeURIComponent((url.split("/sites/")[1] || "").split("/")[0] || ""));
  const title = squash(t.site || "");
  if (!seg && !title) return "unknown";
  // The longest team name the site starts with decides, so an archived
  // "P-517-SGH-Phase 2" is not taken for the active "P-517-SGH".
  let best: { len: number; state: TeamState } | null = null;
  for (const [list, state] of [[active, "active"], [archived, "archived"]] as const) {
    for (const name of list) {
      const n = squash(name);
      if (n.length < 4 || n.length <= (best?.len ?? 0)) continue;
      if (seg.startsWith(n) || title.startsWith(n)) best = { len: n.length, state };
    }
  }
  return best ? best.state : "archived";
}

export async function buildTimeTracking() {
  const [tj, tr] = await Promise.all([getTijoriStore(), getTrackerStore()]);

  // One list of every Tijori project. The Projects page gives the full list
  // (dates, category); the Production Tracker (Archive, then Active) adds the
  // team and production status wherever it has the project.
  type Merged = TijoriRow & {
    source: "active" | "archive" | "projects";
    projectStatus?: string;
    category?: string;
    deliveredOn?: string;
    teamKnown: boolean;
  };
  const merged = new Map<string, Merged>();
  for (const p of tj.projects) {
    merged.set(p.no, {
      no: p.no,
      name: p.name,
      client: p.client,
      added: p.added,
      target: p.target,
      status: p.status,
      projectStatus: p.status,
      category: p.category,
      deliveredOn: p.delivered,
      source: "projects",
      teamKnown: false,
    });
  }
  const overlay = (r: TijoriRow, source: "active" | "archive") => {
    const prev = merged.get(r.no);
    const clean = Object.fromEntries(
      Object.entries(r).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length))
    ) as TijoriRow;
    merged.set(r.no, {
      ...(prev || { teamKnown: true, source }),
      ...clean,
      projectStatus: prev?.projectStatus,
      category: prev?.category,
      deliveredOn: prev?.deliveredOn,
      source,
      teamKnown: true,
    } as Merged);
  };
  for (const r of tj.archiveRows) overlay(r, "archive");
  for (const r of tj.rows) overlay(r, "active");
  const rows = [...merged.values()];
  const byNo = new Map(rows.map((r) => [r.no, r]));

  // Code (e.g. SC14) -> sub-project number, per parent.
  const subByCode = new Map<string, string>();
  for (const r of rows) {
    const i = r.no.indexOf("-");
    if (i < 0) continue;
    const code = codeOf(r.name);
    if (code) subByCode.set(r.no.slice(0, i) + ":" + code, r.no);
  }

  // Sub-projects per parent number (729 -> 729-1, 729-2).
  const subsOf = new Map<string, string[]>();
  for (const r of rows) {
    const i = r.no.indexOf("-");
    if (i < 0) continue;
    const list = subsOf.get(r.no.slice(0, i)) || [];
    list.push(r.no);
    subsOf.set(r.no.slice(0, i), list);
  }

  const trackersByNo = new Map<string, TrackerFile[]>();
  const shared = new Set<string>(); // "no|path" where one file covers several sub-projects
  const unmatched: { file?: string; site?: string; path: string; modified?: string }[] = [];
  for (const t of Object.values(tr.trackers)) {
    const { no, code } = trackerIdentity(t);
    let targets: string[] = [];
    if (no && byNo.has(no)) targets = [no];
    if (no && code && (!targets.length || !no.includes("-"))) {
      const sub = subByCode.get(no.split("-")[0] + ":" + code);
      if (sub) targets = [sub];
    }
    // "Time Tracker 729" when Tijori only has 729-1 and 729-2: it covers them.
    if (!targets.length && no && !no.includes("-") && subsOf.has(no)) {
      targets = subsOf.get(no)!;
      if (targets.length > 1) for (const n of targets) shared.add(n + "|" + t.path);
    }
    if (!targets.length) {
      unmatched.push({ file: t.file, site: t.site, path: t.path, modified: t.modified });
      continue;
    }
    for (const target of targets) {
      const list = trackersByNo.get(target) || [];
      list.push(t);
      trackersByNo.set(target, list);
    }
  }

  const now = Date.now();
  // Active teams never include an archived one (older SyncHub could list an
  // archived team as active when Teams' archive filter wasn't read).
  const archivedKey = new Set((tr.activeTeams?.archived || []).map(teamKey));
  const activeList = (tr.activeTeams?.names || []).filter((n) => !archivedKey.has(teamKey(n)));
  const activeTeams = activeList.length ? activeList : null;
  // Number → active team name, e.g. "769" → "P-769-Edge Inference- Sites Portfolio".
  const activeTeamName = new Map<string, string>();
  for (const n of activeTeams || []) {
    const k = teamNumber(n);
    if (k && (!activeTeamName.has(k) || n.length > activeTeamName.get(k)!.length)) activeTeamName.set(k, n);
  }
  const numbers = (list: string[]) =>
    new Set(list.map(teamNumber).filter((x): x is string => !!x));
  const teamNos = activeTeams
    ? {
        active: numbers(activeTeams),
        archived: tr.activeTeams?.archived ? numbers(tr.activeTeams.archived) : null,
      }
    : null;
  // Until SyncHub has finished its first full read, a missing tracker may
  // simply not be read yet, so it isn't reported as missing.
  const trackersReady = !!tr.lastScanAt && !(tr.scan?.pending && tr.scan.pending > 0);
  const projects: ProjectView[] = rows.map((r) => {
    const d = tj.details[r.no];
    const files = (trackersByNo.get(r.no) || []).sort((a, b) =>
      (b.modified || "").localeCompare(a.modified || "")
    );
    const t = files[0];
    const status = r.status || "";
    // A parent like 769 whose sub-projects have their own trackers is judged
    // through its sub-projects, not on its own.
    const isParent = (subsOf.get(r.no) || []).length > 0;
    const evaluated = ACTIVE.includes(status.toLowerCase()) && !(isParent && !t);

    const team = {
      pm: d?.team?.pm?.join(", ") || (assigned(r.pm) ? r.pm : undefined),
      arch: d?.team?.arch?.join(", ") || (assigned(r.arch) ? r.arch : undefined),
      mep: d?.team?.mep?.join(", ") || (assigned(r.mep) ? r.mep : undefined),
      qc: d?.team?.qc?.join(", ") || (assigned(r.qc) ? r.qc : undefined),
    };

    const delText = ((d?.deliverables || []).join(" ") + " " + (d?.deliverablesNotes || "")).toLowerCase();
    const no2d = /no 2d|no two[- ]d/.test(delText);
    // Projects that never reached the Production Tracker have no team on
    // record, so no sheet can be called "needed" for them.
    const known = r.teamKnown || !!d;
    // Tijori's scope section has been filled in (any EMD, tier or deliverable).
    const scopeFilled =
      assigned(d?.archEmdInterior) || assigned(d?.archEmdExterior) ||
      assigned(d?.mepEmd) || assigned(d?.mepTier) || delText.trim().length > 0;
    const whyAll: Record<SheetKey, string | null> = {
      pc: "Point cloud alignment is part of every project",
      arch: team.arch
        ? `Arch team in Tijori: ${team.arch}`
        : assigned(d?.archEmdInterior) || assigned(d?.archEmdExterior)
          ? "Arch EMD set in Tijori"
          : /arch(itectural)?\s*(revit\s*)?(model|file)/.test(delText)
            ? "Arch model in Tijori deliverables"
            : null,
      // Scope decides first. A person in the MEP slot doesn't put MEP in
      // scope when Tijori's scope is filled in and says nothing about MEP
      // (e.g. #740: Arch EMD 100, MEP EMD and MEP Tier empty).
      mep: assigned(d?.mepEmd)
        ? "MEP EMD set in Tijori"
        : assigned(d?.mepTier)
          ? "MEP tier set in Tijori"
          : /\bmep\b/.test(delText)
            ? "MEP in Tijori deliverables"
            : team.mep && !scopeFilled
              ? `MEP team in Tijori: ${team.mep}`
              : null,
      dwg: !no2d && /\bdwg\b|autocad|\bcad\b/.test(delText) ? "DWG in Tijori deliverables" : null,
      pdf:
        !no2d && (/\bpdf\b/.test(delText) || /2d\s*(documentation|documents|drawings|set)/.test(delText))
          ? "PDF / 2D set in Tijori deliverables"
          : null,
      qc: team.qc ? `QC in Tijori: ${team.qc}` : null,
    };
    const why: Record<SheetKey, string | null> = known
      ? whyAll
      : { pc: null, arch: null, mep: null, dwg: null, pdf: null, qc: null };

    const sheets: SheetView[] = SHEET_KEYS.map((key) => {
      const matches = (t?.sheets || []).filter((s) => sheetKeyOf(s.name) === key);
      const people: Record<string, number> = {};
      let hours = 0, daysLogged = 0;
      let lastEntry: string | null = null;
      for (const s of matches) {
        hours += s.hours;
        daysLogged += s.daysLogged || 0;
        for (const [p, h] of Object.entries(s.people)) people[p] = (people[p] || 0) + h;
        if (s.lastEntry && (!lastEntry || s.lastEntry > lastEntry)) lastEntry = s.lastEntry;
      }
      const expected = !!why[key];
      const filled = hours > 0;
      // Older trackers were made before some sheets (e.g. PC Alignment)
      // were added to the template: a sheet that isn't in the file can't be
      // "empty", so it isn't counted as missing.
      const absent = !!t && !!t.sheets && t.sheets.length > 0 && matches.length === 0;
      const state: SheetView["state"] = filled
        ? expected ? "ok" : "extra"
        : absent ? "absent" : expected ? "miss" : "na";
      return {
        key,
        state,
        hours: Math.round(hours * 100) / 100,
        people,
        lastEntry,
        daysLogged,
        why: why[key] || undefined,
      };
    });

    const totalHours = Math.round(sheets.reduce((a, s) => a + s.hours, 0) * 100) / 100;
    const lastEntry = sheets.reduce<string | null>(
      (a, s) => (s.lastEntry && (!a || s.lastEntry > a) ? s.lastEntry : a),
      null
    );

    // Tijori sometimes still says "Awaiting Data" after work has started.
    // If the tracker already has hours, check it like a project in production
    // and say that Tijori's status is out of date.
    const loggedWhileWaiting =
      !evaluated && !!t && totalHours > 0 && /awaiting data|on hold/i.test(status);
    const checked = evaluated || loggedWhileWaiting;

    const issues: string[] = [];
    let stale = false;
    if (loggedWhileWaiting) issues.push(`Tijori still says ${status}, but hours are logged`);
    if (checked) {
      if (!t) {
        if (trackersReady) issues.push("Tracker missing");
      } else if (t.error && !(t.sheets && t.sheets.length)) {
        issues.push("Tracker could not be read");
      } else {
        if (!t.areaSf) issues.push("Area SF missing");
        const missing = sheets.filter((s) => s.state === "miss").map((s) => SHEET_LABEL[s.key]);
        if (missing.length) issues.push(`${missing.join(", ")} entries missing`);
        if (status.toLowerCase() === "in production" && t.modified) {
          const days = (now - new Date(t.modified).getTime()) / 86400000;
          if (days > STALE_DAYS) {
            stale = true;
            issues.push(`Not updated in ${Math.floor(days)} days`);
          }
        }
      }
    }

    const i = r.no.indexOf("-");
    return {
      no: r.no,
      parent: i > 0 ? r.no.slice(0, i) : null,
      name: r.name,
      client: r.client,
      status,
      projectStatus: r.projectStatus,
      source: r.source,
      teamKnown: known,
      category: r.category,
      added: r.added,
      target: r.target,
      deliveredOn: r.deliveredOn || r.lastDelivered,
      platforms: r.platforms,
      team,
      tijoriArea: d?.approxArea && d.approxArea !== "—" ? d.approxArea : undefined,
      deliverables: d?.deliverables,
      deliverablesNotes: d?.deliverablesNotes,
      tracker: t
        ? {
            file: t.file,
            path: t.path,
            modified: t.modified,
            modifiedBy: t.modifiedBy,
            areaSf: t.areaSf,
            tier: t.tier,
            error: t.error,
            others: files.length - 1,
            shared: shared.has(r.no + "|" + t.path),
            teamState: teamStateOf(t, activeTeams, tr.activeTeams?.archived || []),
          }
        : null,
      sheets,
      totalHours,
      lastEntry,
      evaluated: checked,
      issues,
      stale,
      complete: checked && !!t && issues.length === 0,
      pendingRead: !t && !trackersReady,
      teamState: projectTeamStateOf(r.no, teamNos),
      teamName: activeTeamName.get(r.no) || activeTeamName.get(r.no.split("-")[0]),
    };
  });

  return {
    tijoriUpdatedAt: tj.updatedAt,
    projectsUpdatedAt: tj.projectsUpdatedAt,
    trackersUpdatedAt: tr.updatedAt,
    lastScanAt: tr.lastScanAt,
    scan: tr.scan,
    trackerCount: Object.keys(tr.trackers).length,
    teamsReadAt: tr.activeTeams?.readAt,
    // Every active team's name (from the Teams list), for "Add channel".
    activeTeamNames: [...(activeTeams || [])].sort((x, y) => x.localeCompare(y, undefined, { numeric: true })),
    trackersReady,
    detailsCount: Object.keys(tj.details).length,
    projects,
    unmatched: unmatched.sort((a, b) => (b.modified || "").localeCompare(a.modified || "")),
  };
}
