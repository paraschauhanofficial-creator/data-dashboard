"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type SourceState = "in" | "out" | "unknown" | "off";

type Presence = {
  lastSeen?: string;
  syncing?: boolean;
  sources?: Record<string, SourceState>;
};

const SOURCES = [
  { kind: "tijori", label: "Tijori" },
  { kind: "navvis", label: "IVION" },
  { kind: "teams", label: "Teams" },
];

// The extension checks in every minute; allow a little slack before "offline".
const ONLINE_WINDOW_MS = 150_000;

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

    async function poll() {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session) return;
        const res = await fetch("/api/synchub/status", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!alive) return;
        setPresence(data.presence || {});
        setServerNow(data.now ? new Date(data.now).getTime() : Date.now());
      } catch {
        // Network hiccup: keep the last known state.
      }
    }

    poll();
    const id = setInterval(poll, 30_000);
    window.addEventListener("focus", poll);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener("focus", poll);
    };
  }, []);

  const connected =
    !!presence.lastSeen &&
    serverNow - new Date(presence.lastSeen).getTime() < ONLINE_WINDOW_MS;

  return {
    connected,
    syncing: connected && presence.syncing === true,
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
  const { connected, syncing, sourceState } = useSyncHubPresence();

  const label = syncing ? "Syncing…" : connected ? "Connected" : "Offline";
  const summary = syncing
    ? "SyncHub is syncing right now"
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
