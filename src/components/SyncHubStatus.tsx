"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { authFetch } from "@/lib/auth-fetch";

type SourceState = "in" | "out" | "unknown" | "off";

export type SyncProgress = { step: string; done: number; total: number };

type Presence = {
  lastSeen?: string;
  syncing?: boolean;
  progress?: SyncProgress | null;
  sources?: Record<string, SourceState>;
  version?: string;
};

const SOURCES = [
  { kind: "tijori", label: "Tijori" },
  { kind: "navvis", label: "IVION" },
  { kind: "teams", label: "Teams" },
];

// The extension checks in every minute; allow a little slack before "offline".
const ONLINE_WINDOW_MS = 480_000; // SyncHub checks in every 3 minutes

const STATE_TEXT: Record<SourceState, string> = {
  in: "signed in",
  out: "signed out — open it and sign in",
  unknown: "not checked yet — open it from SyncHub's workspace",
  off: "turned off or no URL set in SyncHub",
};

export function useSyncHubPresence() {
  const [presence, setPresence] = useState<Presence>({});
  const [serverNow, setServerNow] = useState<number>(0);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      clearTimeout(timer);
      // A tab in the background doesn't ask: it catches up when it's shown.
      if (document.visibilityState !== "visible") return;
      let syncing = false;
      try {
        const res = await authFetch("/api/synchub/status");
        if (res && res.ok) {
          const data = await res.json();
          if (!alive) return;
          setPresence(data.presence || {});
          setServerNow(data.now ? new Date(data.now).getTime() : Date.now());
          syncing = data.presence?.syncing === true;
        }
      } catch {
        // Network hiccup: keep the last known state.
      }
      // Check more often while a sync is running, so progress moves.
      if (alive) timer = setTimeout(poll, syncing ? 20_000 : 60_000);
    }

    poll();
    const onShow = () => document.visibilityState === "visible" && poll();
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);

  const connected =
    !!presence.lastSeen &&
    serverNow - new Date(presence.lastSeen).getTime() < ONLINE_WINDOW_MS;

  return {
    connected,
    syncing: connected && presence.syncing === true,
    progress: connected && presence.syncing === true ? presence.progress ?? null : null,
    version: connected ? presence.version : undefined,
    sourceState: (kind: string): SourceState =>
      connected ? presence.sources?.[kind] ?? "unknown" : "unknown",
  };
}

function dotColor(state: SourceState) {
  if (state === "in") return "var(--green)";
  if (state === "out") return "var(--red)";
  return "var(--faint)";
}

export default function SyncHubStatus() {
  const { connected, syncing, sourceState, progress } = useSyncHubPresence();

  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : null;
  const label = syncing ? (pct !== null ? `Syncing ${pct}%` : "Syncing…") : connected ? "Connected" : "Offline";
  const summary = syncing
    ? progress
      ? `SyncHub: ${progress.step}${progress.total ? ` (${progress.done} of ${progress.total})` : ""}`
      : "SyncHub is syncing right now"
    : connected
    ? "SyncHub extension is connected"
    : "SyncHub extension is offline — open Chrome with the extension installed";

  return (
    <Link
      href="/synchub"
      title={summary}
      className="scroll-x inline-flex max-w-full items-center gap-3 self-start whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm transition-colors hover:border-[var(--border-strong)] sm:self-auto"
    >
      <span className="flex items-center gap-1.5">
        <span
          className={`h-2 w-2 rounded-full ${syncing ? "animate-pulse" : ""}`}
          style={{
            backgroundColor: syncing
              ? "var(--accent)"
              : connected
              ? "var(--green)"
              : "var(--faint)",
          }}
        />
        <span className="font-medium text-[var(--text)]">SyncHub</span>
        <span className="text-[var(--muted)]">{label}</span>
      </span>

      <span aria-hidden className="h-4 w-px bg-[var(--border)]" />

      {SOURCES.map((s) => {
        const state = sourceState(s.kind);
        return (
          <span
            key={s.kind}
            title={`${s.label}: ${connected ? STATE_TEXT[state] : "unknown while SyncHub is offline"}`}
            className="flex items-center gap-1.5 text-[var(--muted)]"
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: dotColor(state) }}
            />
            {s.label}
          </span>
        );
      })}
    </Link>
  );
}

// A bar showing what the running sync is doing, e.g. "Reading tracker files
// 120 of 409". Shows nothing when SyncHub is idle.
export function SyncProgressBar() {
  const { syncing, progress } = useSyncHubPresence();
  if (!syncing) return null;
  const known = !!progress && progress.total > 0;
  const pct = known ? Math.min(100, Math.round((progress!.done / progress!.total) * 100)) : 0;
  return (
    <div
      role="status"
      aria-live="polite"
      className="mb-4 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/[0.06] px-4 py-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <span className="font-medium text-[var(--text)]">
          SyncHub is syncing: {progress?.step || "starting"}
        </span>
        <span className="num text-xs text-[var(--muted)]">
          {known ? `${progress!.done} of ${progress!.total} · ${pct}%` : "working…"}
        </span>
      </div>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={known ? pct : undefined}
      >
        <div
          className={`h-full rounded-full bg-[var(--accent)] transition-[width] duration-700 ${known ? "" : "w-1/3 animate-pulse"}`}
          style={known ? { width: `${Math.max(pct, 2)}%` } : undefined}
        />
      </div>
      <p className="mt-1.5 text-xs text-[var(--faint)]">
        The page updates on its own as files are read. You can keep working.
      </p>
    </div>
  );
}
