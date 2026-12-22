"use client";

import { authFetch } from "@/lib/auth-fetch";

// The project drives (T:, \\dataserver\Projects, and archive servers), read
// in this browser.
//
// You add each folder once (Windows' folder picker); Chrome keeps the choice
// for this browser and asks to allow it ("Allow on every visit"). Access is
// READ ONLY: the dashboard can list folders and files, never create, rename,
// move or delete anything. Only names, sizes and dates are read (never file
// contents), and only those are sent to the dashboard.
//
// For each active project it looks at
//   <folder>\<YYMM>BS_<project no>_<name>\05-Incoming\PC Data\…
// (archive folders without that: the project folder itself) and lists the
// point-cloud files under it (.rcs, .rcp, .e57, …).

type Perm = "granted" | "denied" | "prompt";
type FileH = { kind: "file"; name: string; getFile(): Promise<File> };
type DirH = {
  kind: "directory";
  name: string;
  values(): AsyncIterable<DirH | FileH>;
  queryPermission?(o: { mode: "read" }): Promise<Perm>;
  requestPermission?(o: { mode: "read" }): Promise<Perm>;
};

const DB = "bimstream-drive";
const STORE = "handles";
const LAST = "bimstream-drive-scanned";
const CLOUD = /\.(rcs|rcp|e57|las|laz|pts|ptx|lgs|fls)$/i;
const MAX_FILES = 600; // per project
const MAX_DEPTH = 5; // folders below PC Data

export const driveSupported = () => typeof window !== "undefined" && "showDirectoryPicker" in window;

function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    };
  });
}

export type DriveFolder = { id: string; label: string; handle: DirH };

export async function savedFolders(): Promise<DriveFolder[]> {
  try {
    const all = (await idb<DriveFolder[]>("readonly", (s) => s.getAll())) || [];
    return all.filter((f) => f && f.handle && f.id).sort((a, b) => a.label.localeCompare(b.label));
  } catch {
    return [];
  }
}

// Opens Windows' folder picker; read access only. `label` names it on the
// dashboard (e.g. "T: Projects", "Archive 2").
export async function addFolder(label: string): Promise<DriveFolder | null> {
  const pick = (window as unknown as { showDirectoryPicker?: (o: object) => Promise<DirH> }).showDirectoryPicker;
  if (!pick) return null;
  const handle = await pick({ id: "bimstream-projects", mode: "read" });
  const f: DriveFolder = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, label: (label || handle.name).slice(0, 60), handle };
  await idb("readwrite", (s) => s.put(f, f.id));
  return f;
}

export async function removeFolder(id: string) {
  await idb("readwrite", (s) => s.delete(id)).catch(() => {});
  await authFetch("/api/drive-scan", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null);
}

// "granted": can be read now. "prompt": needs a click (Chrome asks).
export async function folderAccess(h: DirH, ask: boolean): Promise<Perm> {
  try {
    const now = (await h.queryPermission?.({ mode: "read" })) || "prompt";
    if (now === "granted" || !ask) return now;
    return (await h.requestPermission?.({ mode: "read" })) || "denied";
  } catch {
    return "denied";
  }
}

export const lastDriveScan = () => {
  try {
    return Number(localStorage.getItem(LAST)) || 0;
  } catch {
    return 0;
  }
};

// "2610BS_769_Edge Inference Portfolio" → "769"; "2612BS_459-1_WS …" → "459-1".
export function folderProjectNo(name: string): string | null {
  const m = name.match(/^\d{4}\s*BS_\s*(\d{3,4}(?:[.\-]\d{1,3})?)[_\s-]/i);
  return m ? m[1] : null;
}
export const normNo = (no: string) => no.trim().replace(/^#/, "").replace(/\./g, "-").toLowerCase();

async function child(dir: DirH, name: string): Promise<DirH | null> {
  const want = name.toLowerCase().replace(/[\s_-]+/g, "");
  for await (const e of dir.values()) if (e.kind === "directory" && e.name.toLowerCase().replace(/[\s_-]+/g, "") === want) return e;
  return null;
}

export type DriveFile = { p: string; n: string; s: number; m: number };
export type DriveProject = { no: string; folder: string; pcData: boolean; files: DriveFile[] };

async function listClouds(dir: DirH, path: string, depth: number, out: DriveFile[]) {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
  for await (const e of dir.values()) {
    if (out.length >= MAX_FILES) return;
    if (e.kind === "directory") await listClouds(e, path ? `${path}/${e.name}` : e.name, depth + 1, out);
    else if (CLOUD.test(e.name)) {
      const f = await e.getFile(); // name, size and date only; the contents are not read
      out.push({ p: path, n: e.name, s: f.size, m: f.lastModified });
    }
  }
}

// Reads the active projects' folders. `active` holds normalised project numbers.
export async function scanFolder(root: DirH, active: Set<string>, progress?: (done: number, total: number, name: string) => void): Promise<DriveProject[]> {
  const folders: { no: string; dir: DirH }[] = [];
  for await (const e of root.values()) {
    if (e.kind !== "directory") continue;
    const no = folderProjectNo(e.name);
    if (no && active.has(normNo(no))) folders.push({ no, dir: e });
  }
  const out: DriveProject[] = [];
  for (const [i, { no, dir }] of folders.entries()) {
    progress?.(i, folders.length, dir.name);
    const incoming = await child(dir, "05-Incoming");
    const pc = incoming ? await child(incoming, "PC Data") : null;
    const files: DriveFile[] = [];
    // Archive folders may not have 05-Incoming\PC Data: then the project folder.
    await listClouds(pc || dir, pc ? "" : "_", 0, files).catch(() => {});
    out.push({ no, folder: dir.name, pcData: !!pc, files });
  }
  progress?.(folders.length, folders.length, "");
  return out;
}

// Scan one folder and send its names and dates to the dashboard.
export async function runDriveScan(f: DriveFolder, active: Set<string>, progress?: (done: number, total: number, name: string) => void) {
  const projects = await scanFolder(f.handle, active, progress);
  const res = await authFetch("/api/drive-scan", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: f.id, label: f.label, root: f.handle.name, projects }),
  });
  if (!res || !res.ok) throw new Error("The dashboard did not save the drive scan.");
  try {
    localStorage.setItem(LAST, String(Date.now()));
  } catch {}
  return projects.length;
}
