"use client";

import { authFetch } from "@/lib/auth-fetch";

// The folder on this computer where you keep downloaded E57 files (ACC
// backup). Picked once with Windows' folder picker; READ ONLY: only file
// names, sizes and dates are read and sent to the dashboard, never contents.
// Kept in this browser (its own store, apart from the project drives).

type Perm = "granted" | "denied" | "prompt";
type FileH = { kind: "file"; name: string; getFile(): Promise<File> };
type DirH = {
  kind: "directory";
  name: string;
  values(): AsyncIterable<DirH | FileH>;
  queryPermission?(o: { mode: "read" }): Promise<Perm>;
  requestPermission?(o: { mode: "read" }): Promise<Perm>;
};

const DB = "bimstream-e57";
const STORE = "handles";
const KEY = "e57";
const MAX = 5000;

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

export const e57Supported = () => typeof window !== "undefined" && "showDirectoryPicker" in window;

export async function e57Folder(): Promise<DirH | null> {
  try {
    return (await idb<DirH | undefined>("readonly", (s) => s.get(KEY))) || null;
  } catch {
    return null;
  }
}

export async function pickE57Folder(): Promise<DirH | null> {
  const pick = (window as unknown as { showDirectoryPicker?: (o: object) => Promise<DirH> }).showDirectoryPicker;
  if (!pick) return null;
  const h = await pick({ id: "bimstream-e57", mode: "read" });
  await idb("readwrite", (s) => s.put(h, KEY));
  return h;
}

export async function forgetE57Folder() {
  await idb("readwrite", (s) => s.delete(KEY)).catch(() => {});
}

// "granted": readable now; "prompt": needs a click (Chrome asks once).
export async function e57Access(h: DirH, ask: boolean): Promise<Perm> {
  try {
    const now = (await h.queryPermission?.({ mode: "read" })) || "prompt";
    if (now === "granted" || !ask) return now;
    return (await h.requestPermission?.({ mode: "read" })) || "denied";
  } catch {
    return "denied";
  }
}

// Lists the .e57 files (and their folders) and sends names, sizes and dates.
// True when something changed since the last read.
export async function readE57Folder(h: DirH): Promise<boolean> {
  const files: { p: string; n: string; s: number; m: number }[] = [];
  const walk = async (d: DirH, path: string, depth: number) => {
    if (depth > 4 || files.length >= MAX) return;
    for await (const e of d.values()) {
      if (files.length >= MAX) return;
      if (e.kind === "directory") await walk(e, path ? `${path}/${e.name}` : e.name, depth + 1);
      else if (/\.e57$/i.test(e.name)) {
        const f = await e.getFile(); // name, size, date; the contents are not read
        files.push({ p: path, n: e.name, s: f.size, m: f.lastModified });
      }
    }
  };
  await walk(h, "", 0);
  const res = await authFetch("/api/acc-backup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "e57", folder: h.name, files }) });
  if (!res?.ok) throw new Error("Could not save the E57 list");
  return !!(await res.json().catch(() => null))?.changed;
}
