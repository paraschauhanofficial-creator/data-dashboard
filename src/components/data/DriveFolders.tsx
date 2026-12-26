"use client";

import { useCallback, useEffect, useState } from "react";
import { FolderOpen, RefreshCw, Trash2 } from "lucide-react";
import Button from "@/components/ui/Button";
import Pill from "@/components/ui/Pill";
import { inputClass } from "@/components/ui/Controls";
import { authFetch } from "@/lib/auth-fetch";
import { addFolder, driveSupported, folderAccess, lastDriveScan, normNo, removeFolder, runDriveScan, savedFolders, type DriveFolder } from "@/lib/drive-scan";

type Access = "granted" | "denied" | "prompt";

// The active projects' numbers, which are the folders that get read.
async function activeNos(): Promise<Set<string>> {
  const res = await authFetch("/api/data-overview");
  if (!res || !res.ok) throw new Error("Could not load the project list.");
  const d = await res.json();
  // Sub-projects (769-21) keep their data in the main project's folder (769).
  const set = new Set<string>();
  for (const p of (d.projects || []) as { no: string }[]) {
    set.add(normNo(p.no));
    set.add(normNo(p.no).split("-")[0]);
  }
  return set;
}

// Reads every drive folder this browser may read; returns how many were read.
export async function scanAllDrives(onStep?: (text: string) => void): Promise<number> {
  const folders = await savedFolders();
  const ok: DriveFolder[] = [];
  for (const f of folders) if ((await folderAccess(f.handle, false)) === "granted") ok.push(f);
  if (!ok.length) return 0;
  const active = await activeNos();
  for (const f of ok) await runDriveScan(f, active, (done, total, name) => onStep?.(`${f.label}: ${done} of ${total}${name ? ` · ${name}` : ""}`));
  return ok.length;
}

export function useDriveFolders() {
  const [folders, setFolders] = useState<(DriveFolder & { access: Access })[]>([]);
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    const list = await savedFolders();
    setFolders(await Promise.all(list.map(async (f) => ({ ...f, access: await folderAccess(f.handle, false) }))));
    setLoaded(true);
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void reload(), 0);
    return () => clearTimeout(t);
  }, [reload]);
  return { folders, reload, loaded };
}

// SyncHub page: the project drives this browser reads (T:, archive servers).
export default function DriveFolders() {
  const { folders, reload } = useDriveFolders();
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setSupported(driveSupported()), 0);
    return () => clearTimeout(t);
  }, []);
  const last = lastDriveScan();
  const [others, setOthers] = useState<{ id: string; label: string; root: string | null; at: string; projects: number }[]>([]);
  useEffect(() => {
    let live = true;
    authFetch("/api/drive-scan")
      .then((r) => (r?.ok ? r.json() : null))
      .then((b) => live && b?.drives && setOthers(b.drives))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [busy]);

  async function add() {
    setMsg(null);
    try {
      const f = await addFolder(label.trim());
      if (f) {
        setLabel("");
        await reload();
        setMsg(`Added "${f.label}". Press Read now to read it.`);
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setMsg(e instanceof Error ? e.message : "Could not add the folder.");
    }
  }

  async function scan() {
    setMsg(null);
    // Folders that need Chrome's permission again ask now (this is a click).
    for (const f of folders) if (f.access !== "granted") await folderAccess(f.handle, true);
    await reload();
    try {
      setBusy("Starting");
      const n = await scanAllDrives((t) => setBusy(t));
      setMsg(n ? `Read ${n} folder${n === 1 ? "" : "s"}. The Data page shows the result.` : "No folder could be read: allow access first.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "The read stopped.");
    } finally {
      setBusy(null);
      await reload();
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="text-sm font-semibold">Project drives</h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            The folders that hold the project folders: T: (\\dataserver\Projects) and archive servers. Read only: the dashboard lists folder and file names and dates under each active
            project&apos;s 05-Incoming\PC Data, never the contents, and never changes anything on the drive. Chrome remembers each folder in this browser; choose{" "}
            <span className="font-medium">Allow on every visit</span> when it asks. The Data page reads them again when you open it (at most every 30 minutes).
          </p>
        </div>
        <Button onClick={scan} disabled={!!busy || !folders.length}>
          <RefreshCw size={15} className={busy ? "animate-spin" : undefined} />
          {busy ? "Reading…" : "Read now"}
        </Button>
      </div>

      {!supported && <p className="mt-3 text-sm text-[var(--amber)]">This browser cannot read folders. Use Chrome or Edge on a computer that has the drive.</p>}

      <ul className="mt-3 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
        {folders.length ? (
          folders.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <FolderOpen size={15} className="shrink-0 text-[var(--faint)]" />
                <span className="font-medium">{f.label}</span>
                <span className="truncate text-xs text-[var(--faint)]">{f.handle.name}</span>
              </span>
              <span className="flex items-center gap-2">
                {f.access === "granted" ? <Pill tone="green">Can read</Pill> : <Pill tone="amber">Needs your OK</Pill>}
                <button
                  type="button"
                  onClick={async () => {
                    await removeFolder(f.id);
                    await reload();
                  }}
                  className="rounded p-1 text-[var(--faint)] hover:text-[var(--red)]"
                  aria-label={`Remove ${f.label}`}
                  title="Remove from this list (nothing on the drive changes)"
                >
                  <Trash2 size={14} />
                </button>
              </span>
            </li>
          ))
        ) : (
          <li className="px-3 py-3 text-sm text-[var(--faint)]">{others.length ? "None in this browser." : "No drive folder yet. Add T: (\\dataserver\Projects) first."}</li>
        )}
      </ul>
      {/* Drive folders read on another computer (e.g. the office PC): listed here
          too, so a browser without them (at home) still sees what is read. */}
      {others.filter((d) => !folders.some((f) => f.label === d.label)).length > 0 && (
        <div className="mt-3">
          <p className="mb-1 text-xs text-[var(--muted)]">Read on another computer (it reads them; this browser does not need to)</p>
          <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {others
              .filter((d) => !folders.some((f) => f.label === d.label))
              .map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <FolderOpen size={15} className="shrink-0 text-[var(--faint)]" />
                    <span className="font-medium">{d.label}</span>
                    {d.root && <span className="truncate text-xs text-[var(--faint)]">{d.root}</span>}
                  </span>
                  <span className="text-xs text-[var(--faint)]">
                    {d.projects} projects · read {new Date(d.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder='Name, e.g. "T: Projects" or "Archive 2"' className={`${inputClass} w-64`} aria-label="Folder name" />
        <Button onClick={add} disabled={!supported}>
          <FolderOpen size={15} /> Add folder
        </Button>
      </div>
      <p className="mt-2 text-xs text-[var(--faint)]">
        {busy ? busy : msg ? msg : last ? `Last read in this browser: ${new Date(last).toLocaleString()}` : "Not read in this browser yet."}
      </p>
    </div>
  );
}
