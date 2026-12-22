"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { authFetch } from "@/lib/auth-fetch";
import { subscribeUpdates } from "@/lib/use-snapshot";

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

// Seen by the server: SyncHub checks in at least every 2 hours (on this computer the dot asks SyncHub itself).
const ONLINE_WINDOW_MS = 3 * 3600_000; // SyncHub checks in at least every 2 hours

const STATE_TEXT: Record<SourceState, string> = {
  in: "signed in",
  out: "signed out — open it and sign in",
  unknown: "not checked yet — open it from SyncHub's workspace",
  off: "turned off or no URL set in SyncHub",
};

// One check for the whole page, shared by every part that shows SyncHub's
// state (the dot, the update banner, progress bars). It asks this computer's
// SyncHub directly first (bridge.js, SyncHub 0.14+), which costs the server
// nothing: every 30 seconds, 10 while it syncs. Without a SyncHub here (a
// phone, another browser) it asks the server: on opening, then every 2
// minutes, and once when the tab is shown again. Hidden tabs never ask.
type Shared = { presence: Presence; serverNow: number };
let shared: Shared = { presence: {}, serverNow: 0 };
const listeners = new Set<(v: Shared) => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let lastAsk = 0;
let asking = false;
type LocalStatus = { version?: string; sources?: Record<string, SourceState>; syncing?: boolean; progress?: SyncProgress | null };
function askLocal(ms = 700): Promise<LocalStatus | null> {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const done = (v: LocalStatus | null) => {
      window.removeEventListener("message", on);
      clearTimeout(t);
      resolve(v);
    };
    const on = (e: MessageEvent) => {
      if (e.source === window && e.data?.source === "synchub" && e.data.id === id) done(e.data.reply || null);
    };
    window.addEventListener("message", on);
    const t = setTimeout(() => done(null), ms);
    window.postMessage({ source: "bimstream-dashboard", type: "synchub-status", id }, window.location.origin);
  });
}
let local = false;
let offUpdates: (() => void) | null = null;
async function ask() {
  clearTimeout(timer);
  if (document.visibilityState !== "visible" || asking) return;
  asking = true;
  lastAsk = Date.now();
  const mine = await askLocal();
  if (mine) {
    local = true;
    shared = {
      presence: { lastSeen: new Date().toISOString(), syncing: !!mine.syncing, progress: mine.progress || null, sources: mine.sources || {}, version: mine.version },
      serverNow: Date.now(),
    };
    for (const f of listeners) f(shared);
    asking = false;
    if (listeners.size) timer = setTimeout(ask, shared.presence.syncing ? 10_000 : 30_000);
    return;
  }
  local = false;
  try {
    const res = await authFetch("/api/synchub/status");
    if (res && res.ok) {
      const data = await res.json();
      shared = { presence: data.presence || {}, serverNow: data.now ? new Date(data.now).getTime() : Date.now() };
      for (const f of listeners) f(shared);
    }
  } catch {
    // Network hiccup: keep the last known state.
  } finally {
    asking = false;
  }
  // From the server: no timer. The page is told when SyncHub checks in
  // (Supabase Realtime), and asks again when the tab is shown.
}
function onShow() {
  if (document.visibilityState === "visible" && Date.now() - lastAsk > (local ? 5_000 : 60_000)) ask();
}

export function useSyncHubPresence() {
  const [{ presence, serverNow }, setState] = useState<Shared>(shared);

  useEffect(() => {
    listeners.add(setState);
    if (listeners.size === 1) {
      document.addEventListener("visibilitychange", onShow);
      window.addEventListener("focus", onShow);
      offUpdates = subscribeUpdates((names) => names.includes("presence") && !local && ask());
    }
    if (Date.now() - lastAsk > 60_000) ask();
    else setTimeout(() => setState(shared), 0);
    return () => {
      listeners.delete(setState);
      if (!listeners.size) {
        clearTimeout(timer);
        document.removeEventListener("visibilitychange", onShow);
        window.removeEventListener("focus", onShow);
        offUpdates?.();
        offUpdates = null;
      }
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
