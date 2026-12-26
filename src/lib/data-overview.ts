import { readJson, writeJson } from "@/lib/synchub-store";
import { getTijoriStore } from "@/lib/timetracking";
import { buildIvion, scanKey } from "@/lib/ivion";
import { getManual } from "@/lib/project-manual";
import type { ManualDrive } from "@/lib/project-manual-types";

// The Data page's overview: every active project with
//  - its IVION data (processed datasets and their dates),
//  - what is on the project drive (T:) under 05-Incoming\PC Data, read by a
//    browser that has the drive (names and dates only, see drive-scan.ts),
//  - whether IVION has data the drive does not have yet,
//  - your Revit check: aligned or not, and the Revit version (2022–2027),
//    for the project and, for portfolios, for each site.

const DRIVE_FILE = "drive-scan.json";
const CHECKS_FILE = "data-checks.json";
export const REVIT_VERSIONS = ["2022", "2023", "2024", "2025", "2026", "2027"];

type DriveFile = { p: string; n: string; s: number; m: number };
type DriveProject = { no: string; folder: string; pcData: boolean; files: DriveFile[] };
// One entry per drive folder added on the SyncHub page (T:, archive servers).
type DriveRoot = { label: string; root?: string; at: string; by?: string; projects: Record<string, DriveProject> };
type DriveStore = { roots?: Record<string, DriveRoot> };
export type Check = { aligned?: boolean; revit?: string; at?: string; by?: string };
type ChecksStore = { projects?: Record<string, Check & { sites?: Record<string, Check> }> };

const normNo = (no: string) => (no || "").trim().replace(/^#/, "").replace(/\./g, "-").toLowerCase();
const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");

// ---- saving -------------------------------------------------------------------

export async function saveDriveScan(body: unknown, by: string) {
  const b = body as { id?: unknown; label?: unknown; root?: unknown; projects?: unknown };
  const id = str(b?.id, 40);
  if (!id || !Array.isArray(b?.projects)) throw new Error("Nothing to save");
  const projects: Record<string, DriveProject> = {};
  for (const p of (b.projects as DriveProject[]).slice(0, 1500)) {
    if (!p || typeof p.no !== "string") continue;
    projects[normNo(p.no)] = {
      no: str(p.no, 20),
      folder: str(p.folder, 200),
      pcData: p.pcData === true,
      files: (Array.isArray(p.files) ? p.files : []).slice(0, 600).map((f) => ({ p: str(f.p, 300), n: str(f.n, 200), s: Number(f.s) || 0, m: Number(f.m) || 0 })),
    };
  }
  const store = await readJson<DriveStore>(DRIVE_FILE, {});
  store.roots ||= {};
  const label = str(b.label, 60) || str(b.root, 60);
  const root = str(b.root, 120);
  const before = store.roots[id];
  // Same files as last time: nothing is written and nothing rebuilt.
  const changed = !before || before.label !== label || before.root !== root || JSON.stringify(before.projects) !== JSON.stringify(projects);
  if (changed) {
    store.roots[id] = { label, root, at: new Date().toISOString(), by, projects };
    await writeJson(DRIVE_FILE, store);
    cache = null;
  }
  return { n: Object.keys(projects).length, changed };
}

export async function removeDriveRoot(id: string) {
  const store = await readJson<DriveStore>(DRIVE_FILE, {});
  if (store.roots?.[id]) {
    delete store.roots[id];
    await writeJson(DRIVE_FILE, store);
    cache = null;
  }
}

export async function saveCheck(body: unknown, by: string) {
  const b = body as { no?: unknown; site?: unknown; aligned?: unknown; revit?: unknown };
  const no = normNo(str(b?.no, 20));
  if (!no) throw new Error("No project");
  const site = str(b?.site, 120);
  const store = await readJson<ChecksStore>(CHECKS_FILE, {});
  store.projects ||= {};
  const p = (store.projects[no] ||= {});
  const target: Check = site ? ((p.sites ||= {})[site] ||= {}) : p;
  if (typeof b.aligned === "boolean") target.aligned = b.aligned;
  if (typeof b.revit === "string") {
    if (b.revit && !REVIT_VERSIONS.includes(b.revit)) throw new Error("Revit version must be 2022–2027");
    target.revit = b.revit || undefined;
  }
  target.at = new Date().toISOString();
  target.by = by;
  await writeJson(CHECKS_FILE, store);
  cache = null;
}

// ---- comparing ---------------------------------------------------------------

// A scan's date as written in file names: "12.14.26" (month.day.year).
const tokensIn = (s: string) => {
  const out = new Set<string>();
  for (const m of s.matchAll(/(?:^|[^0-9])(\d{1,2})[.\-](\d{1,2})[.\-](\d{2})(?![0-9])/g)) {
    const mo = Number(m[1]);
    const d = Number(m[2]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) out.add(`${String(mo).padStart(2, "0")}.${String(d).padStart(2, "0")}.${m[3]}`);
  }
  return out;
};
const scanToken = (name: string) => {
  const k = scanKey(name); // 2026-12-10_14.59.29
  const m = k && k.match(/^\d{2}(\d{2})-(\d{2})-(\d{2})/);
  if (m) return `${m[2]}.${m[3]}.${m[1]}`;
  return [...tokensIn(name)][0] || null;
};
// "FL35- North Fort Myers" → code FL35, place "northfortmyers".
const SCANNERS = /^(vlx|vlx\s*\d*|revo|aerial|drone|blk\w*|navvis|leica|faro|matterport|rtc\w*|e57|rcs|exports?|raw|processed|pano\w*|photos?|images?)$/i;
const siteCode = (s: string) => (s.match(/(?:^|[^A-Za-z0-9])([A-Z]{2}\d{2})[A-Za-z]?(?=[^0-9]|$)/) || [])[1]?.toUpperCase() || null;
const place = (s: string) => s.replace(/^[A-Z]{2}\d{2}[A-Za-z]?\s*[-–]\s*/, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export type MissingSet = { name: string; processedAt: string | null; recordedAt: string | null };
export type Unit = {
  key: string; // site key ("" = whole project)
  label: string;
  ivionSites: string[];
  driveSite: string | null;
  processed: number;
  latestProcessed: string | null;
  files: number;
  latestFile: string | null;
  missing: MissingSet[];
  state: DriveState;
  check: Check;
};
export type DriveState = "missing" | "ok" | "noFolder" | "noIvion" | "notScanned";
export type OverviewProject = {
  no: string;
  name: string;
  client: string;
  status: string;
  added: string;
  folders: string[]; // "T: Projects: 2610BS_769_…", "Archive 2: …"
  unit: Unit; // the whole project
  sites: Unit[]; // portfolios: one per site
  // Set by hand (Data / Projects page): the drive state, a folder.
  hand?: { drive?: ManualDrive; folder?: string; by?: string; at?: string };
};

let cache: { at: number; body: unknown } | null = null;
export function dropDataCache() {
  cache = null;
}

export async function dataOverview() {
  if (cache && Date.now() - cache.at < 60_000) return cache.body;
  const [tj, ivion, drive, checks, manual] = await Promise.all([
    getTijoriStore(),
    buildIvion(),
    readJson<DriveStore>(DRIVE_FILE, {}),
    readJson<ChecksStore>(CHECKS_FILE, {}),
    getManual().catch(() => ({ projects: {} }) as Awaited<ReturnType<typeof getManual>>),
  ]);

  // Active projects: the Projects page, plus sub-projects only in the Production Tracker.
  const DONE = /completed|delivered|archived|cancel/i;
  const list = new Map<string, { no: string; name: string; client: string; status: string; added: string }>();
  for (const p of tj.projects) list.set(normNo(p.no), { no: p.no, name: p.name || "", client: p.client || "", status: p.status || "", added: p.added || "" });
  for (const r of tj.rows) {
    const k = normNo(r.no);
    const x = list.get(k);
    if (!x) list.set(k, { no: r.no, name: r.name || "", client: r.client || "", status: r.status || "", added: "" });
    else if (r.status && /production|awaiting|done|hold|overdue/i.test(r.status)) x.status = x.status || r.status;
  }
  const active = [...list.values()].filter((p) => !DONE.test(p.status));

  const sitesByNo = new Map<string, typeof ivion.sites>();
  for (const s of ivion.sites) if (s.link?.no) sitesByNo.set(normNo(s.link.no), [...(sitesByNo.get(normNo(s.link.no)) || []), s]);
  const roots = Object.values(drive.roots || {});
  const scanned = roots.length > 0;
  // A project's files from every drive folder (T: and archives).
  const driveOf = (k: string) => {
    const parts = roots.map((r) => ({ r, p: r.projects[k] })).filter((x) => x.p);
    if (!parts.length) return null;
    return { folders: parts.map((x) => `${x.r.label}: ${x.p.folder}`), files: parts.flatMap((x) => x.p.files) };
  };

  const unitOf = (key: string, label: string, sites: typeof ivion.sites, files: DriveFile[], driveSite: string | null, hasFolder: boolean, check: Check): Unit => {
    const recs = sites.flatMap((s) => (s.ledger || []).filter((r) => r.processedAt || r.status));
    const fileTokens = new Set<string>();
    for (const f of files) for (const t of tokensIn(`${f.p}/${f.n}`)) fileTokens.add(t);
    const newestFile = Math.max(0, ...files.map((f) => f.m));
    const missing = recs
      .filter((r) => {
        const t = scanToken(r.name);
        if (t && fileTokens.has(t)) return false;
        const at = Date.parse(r.processedAt || "");
        return !(Number.isFinite(at) && newestFile >= at);
      })
      .map((r) => ({ name: r.name, processedAt: r.processedAt || null, recordedAt: r.recordedAt || null }))
      .sort((a, b) => (b.processedAt || "").localeCompare(a.processedAt || ""));
    const latestProcessed = recs.map((r) => r.processedAt || "").sort().pop() || null;
    const state: DriveState = !recs.length ? "noIvion" : !scanned ? "notScanned" : !hasFolder || !files.length ? (missing.length ? "noFolder" : "ok") : missing.length ? "missing" : "ok";
    return {
      key,
      label,
      ivionSites: sites.map((s) => s.name),
      driveSite,
      processed: recs.length,
      latestProcessed,
      files: files.length,
      latestFile: newestFile ? new Date(newestFile).toISOString() : null,
      missing,
      state,
      check,
    };
  };

  const projects: OverviewProject[] = active.map((p) => {
    const k = normNo(p.no);
    const sites = sitesByNo.get(k) || [];
    let d = driveOf(k);
    // A sub-project (769-21) without a folder of its own: its main project's
    // folder (769), in the site folder that matches its code (NH11) or its
    // IVION site's name.
    const main = k.split("-")[0];
    if (!d && main !== k) {
      const md = driveOf(main);
      if (md) {
        const codes = new Set([siteCode(p.name), ...sites.map((s) => siteCode(s.name) || siteCode(s.description || ""))].filter(Boolean) as string[]);
        const places = sites.map((s) => place(s.name)).filter((x) => x.length > 3);
        const siteOf = (f: DriveFile) => f.p.split("/").filter(Boolean)[1] || "";
        const fits = (name: string) => !!name && !SCANNERS.test(name) && ((!!siteCode(name) && codes.has(siteCode(name)!)) || places.some((pl) => place(name).includes(pl) || pl.includes(place(name))));
        const pick = md.files.filter((f) => fits(siteOf(f)));
        if (pick.length) d = { folders: [...new Set(pick.map((f) => `${md.folders[0]} › ${siteOf(f)}`))], files: pick };
      }
    }
    const files = d?.files || [];
    const ck = checks.projects?.[k] || {};
    // Drive site folders: PC Data\<project>\<site>\…, only folders that look
    // like a site (a code like FL35, or the name of one of the project's IVION
    // sites). Capture folders (VLX, Revo, Aerial…) are not sites.
    const ivPlaces = sites.map((s) => place(s.name)).filter((x) => x.length > 3);
    const isSite = (name: string) => !SCANNERS.test(name) && (!!siteCode(name) || ivPlaces.some((pl) => place(name).includes(pl) || pl.includes(place(name))));
    const driveSites = new Map<string, DriveFile[]>();
    for (const f of files) {
      if (f.p === "_" || f.p.startsWith("_/")) continue; // archive layout: no site folders
      const seg = f.p.split("/").filter(Boolean);
      const s = seg.length >= 2 && isSite(seg[1]) ? seg[1] : "";
      if (s) driveSites.set(s, [...(driveSites.get(s) || []), f]);
    }
    const portfolio = sites.length > 1 || driveSites.size > 1;
    // No site folders on the drive: every IVION site is checked against all
    // of the project's files.
    const shared = driveSites.size === 0;
    const units: Unit[] = [];
    if (portfolio) {
      const usedDrive = new Set<string>();
      for (const s of sites) {
        const code = siteCode(s.name) || siteCode(s.description || "");
        const pl = place(s.name);
        const match = [...driveSites.keys()].find((ds) => (code && siteCode(ds) === code) || (pl.length > 3 && (place(ds).includes(pl) || pl.includes(place(ds)))));
        if (match) usedDrive.add(match);
        const key = match || s.name;
        const fs = match ? driveSites.get(match)! : shared ? files : [];
        units.push(unitOf(key, match || s.name, [s], fs, match || null, !!match || (shared && files.length > 0), ck.sites?.[key] || {}));
      }
      for (const [ds, fs] of driveSites) if (!usedDrive.has(ds)) units.push(unitOf(ds, ds, [], fs, ds, true, ck.sites?.[ds] || {}));
      units.sort((a, b) => a.label.localeCompare(b.label));
    }
    const whole = unitOf("", p.name, sites, files, null, !!d && files.length > 0, ck);
    if (portfolio) {
      // A portfolio's missing data is its sites' missing data.
      whole.missing = units.flatMap((u) => u.missing);
      whole.state = !whole.processed ? "noIvion" : !scanned ? "notScanned" : whole.missing.length ? (units.some((u) => u.state === "noFolder") && !units.some((u) => u.state === "missing") ? "noFolder" : "missing") : "ok";
    }
    // Set by hand: "on the drive", "archived" or "not needed" wins over the
    // comparison (nothing counts as missing), and a folder typed in is listed.
    const m = manual.projects[p.no] || manual.projects[k];
    const folders = d?.folders || [];
    let hand: OverviewProject["hand"];
    if (m?.drive || m?.folder) {
      hand = { drive: m.drive?.state, folder: m.folder?.path, by: (m.drive || m.folder)?.by, at: (m.drive || m.folder)?.at };
      if (m.folder?.path && !folders.some((f) => f.includes(m.folder!.path))) folders.unshift(`Set by hand: ${m.folder.path}`);
      if (m.drive) {
        whole.state = "ok";
        whole.missing = [];
        for (const u of units) {
          u.state = "ok";
          u.missing = [];
        }
      }
    }
    return { no: p.no, name: p.name, client: p.client, status: p.status, added: p.added, folders, unit: whole, sites: units, hand };
  });

  const body = {
    drives: Object.entries(drive.roots || {}).map(([id, r]) => ({ id, label: r.label, root: r.root || null, at: r.at, by: r.by || null, projects: Object.keys(r.projects).length })),
    revitVersions: REVIT_VERSIONS,
    projects,
  };
  cache = { at: Date.now(), body };
  return body;
}

// Each project's folders and point-cloud files on the project drives, by
// project number (ACC backup reads them; names, sizes and dates only).
// The drive folders read so far, on whichever computer (for pages in a browser
// that cannot read them itself, e.g. at home).
export async function driveRootsSummary(): Promise<{ id: string; label: string; root: string | null; at: string; projects: number }[]> {
  const drive = await readJson<DriveStore>(DRIVE_FILE, {});
  return Object.entries(drive.roots || {}).map(([id, r]) => ({ id, label: r.label, root: r.root || null, at: r.at, projects: Object.keys(r.projects || {}).length }));
}

export async function driveFilesByProject(): Promise<Map<string, { root: string; folder: string; files: DriveFile[] }[]>> {
  const drive = await readJson<DriveStore>(DRIVE_FILE, {});
  const out = new Map<string, { root: string; folder: string; files: DriveFile[] }[]>();
  for (const r of Object.values(drive.roots || {})) {
    for (const [k, p] of Object.entries(r.projects || {})) {
      out.set(k, [...(out.get(k) || []), { root: r.label, folder: p.folder, files: p.files }]);
    }
  }
  return out;
}
export type { DriveFile };
