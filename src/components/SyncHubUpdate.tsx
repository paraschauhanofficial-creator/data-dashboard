"use client";

import { useEffect, useState } from "react";
import { Download, Check } from "lucide-react";
import Button from "@/components/ui/Button";
import { authFetch } from "@/lib/auth-fetch";
import { useSyncHubPresence } from "@/components/SyncHubStatus";

// "Update SyncHub": saves the latest SyncHub into the extension's folder on
// this computer (Chrome asks once which folder, and for permission to save
// there). Then press Reload in the SyncHub popup; settings stay as they are.

type DirHandle = FileSystemDirectoryHandle & {
  queryPermission?: (o: { mode: "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: "readwrite" }) => Promise<PermissionState>;
};

const DB = "synchub-updater";
function idb<T>(op: (s: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode = "readonly"): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("h");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("h", mode);
      const req = op(tx.objectStore("h"));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    };
  });
}

const newer = (a?: string, b?: string) => {
  if (!a || !b) return false;
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

export default function SyncHubUpdate() {
  const { version: running } = useSyncHubPresence();
  const [latest, setLatest] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const supported = typeof window !== "undefined" && "showDirectoryPicker" in window;

  useEffect(() => {
    authFetch("/api/synchub/package")
      .then((r) => (r && r.ok ? r.json() : null))
      .then((d) => d && setLatest(d.version))
      .catch(() => {});
  }, []);

  async function update() {
    setBusy(true);
    setMsg(null);
    try {
      // The folder: the one chosen before, or ask (Chrome remembers it here).
      let dir = (await idb<DirHandle | undefined>((s) => s.get("dir")).catch(() => undefined)) || null;
      if (dir && dir.queryPermission && (await dir.queryPermission({ mode: "readwrite" })) !== "granted") {
        if (!dir.requestPermission || (await dir.requestPermission({ mode: "readwrite" })) !== "granted") dir = null;
      }
      if (!dir) {
        dir = (await (window as unknown as { showDirectoryPicker: (o: object) => Promise<DirHandle> }).showDirectoryPicker({
          id: "synchub",
          mode: "readwrite",
        })) as DirHandle;
      }
      // Is it really the SyncHub folder?
      const mf = await dir.getFileHandle("manifest.json").catch(() => null);
      const name = mf ? JSON.parse(await (await mf.getFile()).text()).name : null;
      if (name !== "SyncHub") {
        throw new Error("That folder isn't SyncHub. Choose the folder that has SyncHub's manifest.json (the one Chrome loads).");
      }
      await idb((s) => s.put(dir, "dir"), "readwrite").catch(() => {});

      const res = await authFetch("/api/synchub/package?files=1");
      if (!res || !res.ok) throw new Error("Couldn't get the latest SyncHub from the dashboard.");
      const { version, files } = (await res.json()) as { version: string; files: Record<string, string> };

      // manifest.json last, so a half-finished save never looks complete.
      const names = Object.keys(files).sort((a, b) => (a === "manifest.json" ? 1 : b === "manifest.json" ? -1 : 0));
      for (const path of names) {
        const parts = path.split("/");
        let d: FileSystemDirectoryHandle = dir;
        for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
        const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
        const w = await fh.createWritable();
        const bin = atob(files[path]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        await w.write(bytes);
        await w.close();
      }
      setMsg({
        tone: "ok",
        text: `SyncHub ${version} is saved. Open the SyncHub popup and press “Reload SyncHub” (in each Chrome profile that uses this folder). Your settings stay.`,
      });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") setMsg(null);
      else setMsg({ tone: "err", text: e instanceof Error ? e.message : "The update didn't finish." });
    } finally {
      setBusy(false);
    }
  }

  const behind = newer(latest || undefined, running);
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">SyncHub version</h2>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Running <span className="num text-[var(--text)]">{running || "—"}</span> · latest{" "}
            <span className="num text-[var(--text)]">{latest || "—"}</span>
          </p>
        </div>
        {behind ? (
          <span className="shrink-0 rounded-full border border-[var(--accent)]/50 bg-[var(--accent)]/10 px-2 py-0.5 text-[11px] text-[var(--accent)]">
            Update available
          </span>
        ) : latest && running ? (
          <span className="flex shrink-0 items-center gap-1 text-[11px] text-[var(--green)]">
            <Check size={12} /> Up to date
          </span>
        ) : null}
      </div>
      <Button variant={behind ? "primary" : "secondary"} onClick={update} disabled={busy || !supported} className="mt-3 w-full">
        <Download size={16} />
        {busy ? "Saving…" : "Update SyncHub on this computer"}
      </Button>
      <p className="mt-2 text-xs text-[var(--faint)]">
        {supported
          ? "The first time, choose your SyncHub folder and allow saving. After that it's one click."
          : "Open this page in Chrome to update from here."}
      </p>
      {msg && (
        <p role={msg.tone === "err" ? "alert" : "status"} className={`mt-2 text-xs ${msg.tone === "err" ? "text-[var(--red)]" : "text-[var(--green)]"}`}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
