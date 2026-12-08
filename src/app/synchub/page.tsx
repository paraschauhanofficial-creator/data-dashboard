"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Navbar from "@/components/Navbar";
import HeaderActions from "@/components/HeaderActions";
import Button from "@/components/ui/Button";
import { Plug, Check, X, RefreshCw, Copy } from "lucide-react";

type Source = { kind: string; name: string; url: string; enabled: boolean };
type Status = {
  lastSyncAt?: string;
  source?: string;
  received?: number;
  inserted?: number;
  skipped?: number;
};

function timeAgo(iso?: string) {
  if (!iso) return null;
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleString("en-GB");
}

async function authHeaders(): Promise<Record<string, string>> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${session?.access_token ?? ""}`,
  };
}

export default function SyncHubPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [sources, setSources] = useState<Source[]>([]);
  const [status, setStatus] = useState<Status>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
    start();
  }, []);

  async function start() {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.push("/login");
        return;
      }
      await load();
    } finally {
      setLoading(false);
    }
  }

  async function load() {
    setError("");
    try {
      const res = await fetch("/api/synchub/config", {
        headers: await authHeaders(),
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load settings");
      setSources(data.sources || []);
      setStatus(data.status || {});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load settings");
    }
  }

  function update(kind: string, patch: Partial<Source>) {
    setSources((prev) =>
      prev.map((s) => (s.kind === kind ? { ...s, ...patch } : s))
    );
    setMessage("");
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/synchub/config", {
        method: "PUT",
        headers: await authHeaders(),
        body: JSON.stringify({ sources }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save settings");
      setSources(data.sources || sources);
      setMessage("Saved. The extension picks this up on its next sync.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save settings");
    } finally {
      setSaving(false);
    }
  }

  async function copyOrigin() {
    try {
      await navigator.clipboard.writeText(origin);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-[var(--muted)]">
        <span className="text-sm">Loading…</span>
      </main>
    );
  }

  const last = timeAgo(status.lastSyncAt);

  return (
    <main className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-8">
        <div className="mb-6 flex items-start justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
              <Plug size={18} className="text-[var(--accent)]" />
              SyncHub
            </h1>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Connect your sources. The SyncHub browser extension reads them and
              keeps the dashboard in sync.
            </p>
          </div>
          <HeaderActions />
        </div>

        <div className="mb-8">
          <Navbar />
        </div>

        {error && (
          <div className="mb-6 flex max-w-3xl items-center justify-between gap-4 rounded-xl border border-[var(--red)]/40 bg-[var(--red)]/10 px-4 py-3 text-sm text-[var(--red)]">
            <span>{error}</span>
            <button
              onClick={load}
              className="shrink-0 font-medium underline underline-offset-2"
            >
              Retry
            </button>
          </div>
        )}

        <div className="grid max-w-5xl grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Sources */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] lg:col-span-2">
            <div className="border-b border-[var(--border)] px-6 py-4">
              <h2 className="text-sm font-semibold">Connected sources</h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                Tijori is read today. NavVis and Teams readers are coming next.
              </p>
            </div>

            <div className="divide-y divide-[var(--border)]">
              {sources.map((s) => (
                <div
                  key={s.kind}
                  className="flex flex-col gap-3 px-6 py-4 md:flex-row md:items-center"
                >
                  <div className="w-36 shrink-0">
                    <div className="text-sm font-medium">{s.name}</div>
                    <div className="num text-xs text-[var(--faint)]">{s.kind}</div>
                  </div>

                  <input
                    value={s.url}
                    onChange={(e) => update(s.kind, { url: e.target.value })}
                    placeholder="https://…"
                    className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                  />

                  <button
                    onClick={() => update(s.kind, { enabled: !s.enabled })}
                    aria-pressed={s.enabled}
                    className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                      s.enabled
                        ? "border-[var(--green)]/40 text-[var(--green)]"
                        : "border-[var(--border)] text-[var(--faint)]"
                    }`}
                  >
                    {s.enabled ? <Check size={14} /> : <X size={14} />}
                    {s.enabled ? "On" : "Off"}
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] px-6 py-4">
              <span className="text-xs text-[var(--muted)]">{message}</span>
              <Button variant="primary" onClick={save} disabled={saving}>
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </div>

          {/* Status + extension setup */}
          <div className="space-y-6">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Last sync</h2>
                <button
                  onClick={load}
                  title="Refresh"
                  className="text-[var(--muted)] transition-colors hover:text-[var(--text)]"
                >
                  <RefreshCw size={14} />
                </button>
              </div>

              {last ? (
                <div className="mt-3 space-y-1.5 text-sm">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-[var(--green)]" />
                    <span>{last}</span>
                  </div>
                  <div className="text-[var(--muted)]">
                    Added <span className="num text-[var(--text)]">{status.inserted ?? 0}</span>{" "}
                    of <span className="num text-[var(--text)]">{status.received ?? 0}</span>{" "}
                    read · <span className="num">{status.skipped ?? 0}</span> already here
                  </div>
                </div>
              ) : (
                <p className="mt-3 text-sm text-[var(--muted)]">
                  No sync yet. Install the extension and press{" "}
                  <span className="text-[var(--text)]">Sync now</span>.
                </p>
              )}
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <h2 className="text-sm font-semibold">Extension setup</h2>
              <p className="mt-1 text-xs text-[var(--muted)]">
                In the SyncHub extension&apos;s settings, set Dashboard URL to:
              </p>
              <div className="mt-3 flex items-center gap-2">
                <code className="num min-w-0 flex-1 truncate rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs">
                  {origin}
                </code>
                <button
                  onClick={copyOrigin}
                  title="Copy"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
