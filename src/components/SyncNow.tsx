"use client";

import { useCallback, useEffect, useState } from "react";
import { FolderSync, RefreshCw } from "lucide-react";
import Button from "@/components/ui/Button";
import { authFetch } from "@/lib/auth-fetch";
import { folderAccess, savedFolders } from "@/lib/drive-scan";
import { scanAllDrives } from "@/components/data/DriveFolders";

// SyncHub page: start a read now instead of waiting for the schedule.
// Tijori, Teams and IVION go through the dashboard and wake SyncHub (any
// device can press them); the project drives are read here, in this browser.
const SOURCES = [
  { id: "tijori", label: "Tijori", note: "projects, Production Tracker, time trackers" },
  { id: "teams", label: "Teams", note: "the Teams list" },
  { id: "ivion", label: "IVION", note: "awaiting data, new and processing sites" },
] as const;

const ago = (iso?: string) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "asked just now" : m < 60 ? `asked ${m} min ago` : `asked ${new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`;
};

export default function SyncNow() {
  const [asked, setAsked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [drive, setDrive] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await authFetch("/api/synchub/run").catch(() => null);
    if (res && res.ok) setAsked(await res.json());
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function run(what: string) {
    setBusy(what);
    try {
      const res = await authFetch("/api/synchub/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ what }) });
      if (res && res.ok) {
        const d = await res.json();
        setAsked((a) => ({ ...a, [what]: d.at }));
      }
    } finally {
      setBusy(null);
    }
  }

  async function readDrives() {
    setBusy("drives");
    setDrive(null);
    try {
      const folders = await savedFolders();
      if (!folders.length) {
        // Not the office PC (the phone): SyncHub reads them on its computer.
        await run("drives");
        setDrive("Asked SyncHub to read the drives on its computer");
        return;
      }
      for (const f of folders) await folderAccess(f.handle, true); // this click lets Chrome ask
      const n = await scanAllDrives((t) => setDrive(t));
      setDrive(n ? `Read ${n} drive folder${n === 1 ? "" : "s"} just now` : "No drive folder could be read in this browser.");
    } catch (e) {
      setDrive(e instanceof Error ? e.message : "The read stopped.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 md:p-5">
      <h2 className="text-sm font-semibold">Sync now</h2>
      <p className="mt-0.5 text-xs text-[var(--muted)]">Reads straight away instead of waiting for the schedule. SyncHub starts within seconds on the computer where it runs.</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {SOURCES.map((s) => (
          <div key={s.id} className="rounded-lg border border-[var(--border)] p-3">
            <Button onClick={() => run(s.id)} disabled={busy === s.id} className="w-full justify-center">
              <RefreshCw size={15} className={busy === s.id ? "animate-spin" : undefined} />
              Sync {s.label}
            </Button>
            <p className="mt-1.5 text-[11px] text-[var(--faint)]">{s.note}</p>
            <p className="text-[11px] text-[var(--muted)]">{ago(asked[s.id])}</p>
          </div>
        ))}
        <div className="rounded-lg border border-[var(--border)] p-3">
          <Button onClick={readDrives} disabled={busy === "drives"} className="w-full justify-center">
            <FolderSync size={15} className={busy === "drives" ? "animate-pulse" : undefined} />
            Read project drives
          </Button>
          <p className="mt-1.5 text-[11px] text-[var(--faint)]">T: and archives, read only (from the phone: on the office PC)</p>
          <p className="text-[11px] text-[var(--muted)]">{drive || ago(asked.drives)}</p>
        </div>
      </div>
    </div>
  );
}
