"use client";

import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { authFetch } from "@/lib/auth-fetch";
import { nativeApp } from "@/lib/native-app";

// Inside the Android app only: a bar under the top bar when a newer APK has
// been built. "Update" fetches a 10-minute link; the app hands it to the
// phone's browser, which downloads the APK to install over this one.
// Checked when the app opens, then at most every 6 hours when it is shown again.

type Release = { versionCode: number; versionName: string };
const EVERY = 6 * 3600_000;

export default function AppUpdate() {
  const [newer, setNewer] = useState<Release | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const cap = nativeApp();
    if (!cap) return;
    let last = 0;
    const check = async () => {
      if (Date.now() - last < EVERY) return;
      last = Date.now();
      const info = (await cap.nativePromise("BimApp", "info").catch(() => null)) as { versionCode?: number } | null;
      const mine = Number(info?.versionCode) || 0; // builds before 1.0.4 don't say: treat as old
      const res = await authFetch("/api/app/latest").catch(() => null);
      if (!res?.ok) return;
      const r = (await res.json()).release as Release | null;
      let skipped = 0;
      try {
        skipped = Number(sessionStorage.getItem("bs-app-later")) || 0;
      } catch {}
      setNewer(r && r.versionCode > mine && r.versionCode !== skipped ? r : null);
    };
    check();
    const onShow = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, []);

  if (!newer) return null;

  const update = async () => {
    setBusy(true);
    setError(null);
    const res = await authFetch("/api/app/latest?link=1").catch(() => null);
    const link = res?.ok ? ((await res.json()).link as string | null) : null;
    setBusy(false);
    if (!link) {
      setError("Could not get the download. Try again.");
      return;
    }
    // A link outside the dashboard: the app opens it in the phone's browser.
    window.location.href = link;
  };
  const later = () => {
    try {
      sessionStorage.setItem("bs-app-later", String(newer.versionCode));
    } catch {}
    setNewer(null);
  };

  return (
    <div role="status" className="flex items-center gap-3 border-b border-[var(--accent)]/40 bg-[var(--accent)]/10 px-4 py-2 text-sm md:px-8">
      <Download size={16} className="shrink-0 text-[var(--accent)]" />
      <span className="min-w-0 flex-1">
        App update {newer.versionName} is ready.
        {error && <span className="ml-2 text-[var(--red)]">{error}</span>}
      </span>
      <button onClick={update} disabled={busy} className="shrink-0 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-60">
        {busy ? "Getting it…" : "Update"}
      </button>
      <button onClick={later} aria-label="Later" className="shrink-0 rounded-md p-1 text-[var(--muted)] hover:text-[var(--text)]">
        <X size={15} />
      </button>
    </div>
  );
}
