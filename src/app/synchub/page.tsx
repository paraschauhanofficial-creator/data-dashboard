"use client";

import { useEffect, useState } from "react";
import DriveFolders from "@/components/data/DriveFolders";
import SyncNow from "@/components/SyncNow";
import SyncHubHealth from "@/components/SyncHubHealth";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { PageShell } from "@/components/ui/Page";
import { SyncProgressBar } from "@/components/SyncHubStatus";
import { inputClass } from "@/components/ui/Controls";
import Button from "@/components/ui/Button";
import { Check, X, RefreshCw, Copy } from "lucide-react";
import { useSyncHubPresence } from "@/components/SyncHubStatus";
import SyncHubUpdate from "@/components/SyncHubUpdate";

type Source = { kind: string; name: string; url: string; enabled: boolean };
type Status = {
  lastSyncAt?: string;
  source?: string;
  received?: number;
  inserted?: number;
  skipped?: number;
  skippedFinished?: number;
  archivedExisting?: number;
};
type FinishedMode = "skip" | "archive";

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
  const [finishedMode, setFinishedMode] = useState<FinishedMode>("skip");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState("");
  const [secret, setSecret] = useState("");
  const [secretAdminsOnly, setSecretAdminsOnly] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const presence = useSyncHubPresence();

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
      setSecret(data.importSecret || "");
      setSecretAdminsOnly(!!data.secretAdminsOnly);
      setFinishedMode(data.settings?.finishedProjects === "archive" ? "archive" : "skip");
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
        body: JSON.stringify({ sources, settings: { finishedProjects: finishedMode } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save settings");
      setSources(data.sources || sources);
      if (data.settings?.finishedProjects) setFinishedMode(data.settings.finishedProjects);
      setMessage("Saved. The extension picks this up on its next sync.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save settings");
    } finally {
      setSaving(false);
    }
  }

  async function copy(what: "url" | "secret", value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(what);
      setTimeout(() => setCopied(""), 1500);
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
    <PageShell
      title="SyncHub"
      subtitle="Connect your sources. The SyncHub browser extension reads them and keeps the dashboard in sync."
    >
        <SyncProgressBar />
        <SyncNow />
        <SyncHubHealth />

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

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Sources */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] lg:col-span-2">
            <div className="border-b border-[var(--border)] px-4 py-4 md:px-6">
              <h2 className="text-sm font-semibold">Connected sources</h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                Tijori projects and Production Tracker, and the Time Tracker files in Teams, are read today. IVION shows its sign-in state.
              </p>
            </div>

            <div className="divide-y divide-[var(--border)]">
              {sources.map((s) => (
                <div
                  key={s.kind}
                  className="flex flex-col gap-3 px-4 py-4 md:flex-row md:items-center md:px-6"
                >
                  <div className="w-36 shrink-0">
                    <div className="text-sm font-medium">{s.name}</div>
                    {(() => {
                      const st = !s.enabled ? "off" : presence.sourceState(s.kind);
                      const color =
                        st === "in" ? "var(--green)" : st === "out" ? "var(--red)" : "var(--faint)";
                      const text = !presence.connected
                        ? "Extension offline"
                        : st === "in"
                        ? "Signed in"
                        : st === "out"
                        ? "Signed out"
                        : st === "off"
                        ? "Off"
                        : "Not checked yet";
                      return (
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--muted)]">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
                          {text}
                        </div>
                      );
                    })()}
                  </div>

                  <input
                    value={s.url}
                    onChange={(e) => update(s.kind, { url: e.target.value })}
                    placeholder="https://…"
                    className={`${inputClass} min-w-0 flex-1`}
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

            <div className="border-t border-[var(--border)] px-4 py-4 md:px-6">
              <div className="text-sm font-medium">Finished Tijori projects</div>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                Projects Tijori marks Delivered or Completed. Adding them as
                active would show them as open tasks. &ldquo;Add to Archive&rdquo; files
                them in the Archive, and on the next sync also moves finished
                ones an earlier sync added, if nobody has worked on them yet.
              </p>
              <div className="mt-3 inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-1">
                {(
                  [
                    ["skip", "Skip them"],
                    ["archive", "Add to Archive"],
                  ] as [FinishedMode, string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    onClick={() => {
                      setFinishedMode(value);
                      setMessage("");
                    }}
                    aria-pressed={finishedMode === value}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      finishedMode === value
                        ? "bg-[var(--surface-2)] text-[var(--text)]"
                        : "text-[var(--muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] px-4 py-4 md:px-6">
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
                  {(status.archivedExisting ?? 0) > 0 && (
                    <div className="text-xs text-[var(--faint)]">
                      <span className="num">{status.archivedExisting}</span> finished projects
                      moved to Archive
                    </div>
                  )}
                  {(status.skippedFinished ?? 0) > 0 && (
                    <div className="text-xs text-[var(--faint)]">
                      <span className="num">{status.skippedFinished}</span> finished projects
                      skipped (see setting)
                    </div>
                  )}
                </div>
              ) : (
                <p className="mt-3 text-sm text-[var(--muted)]">
                  No sync yet. Install the extension and press{" "}
                  <span className="text-[var(--text)]">Sync now</span>.
                </p>
              )}
            </div>

            <SyncHubUpdate />

            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <h2 className="text-sm font-semibold">Extension setup</h2>
              <p className="mt-1 text-xs text-[var(--muted)]">
                Paste these into the SyncHub extension&apos;s Settings.
              </p>

              <div className="mt-3 text-xs text-[var(--faint)]">Dashboard URL</div>
              <div className="mt-1 flex items-center gap-2">
                <code className="num min-w-0 flex-1 truncate rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs">
                  {origin}
                </code>
                <button
                  onClick={() => copy("url", origin)}
                  title="Copy URL"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
                >
                  {copied === "url" ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>

              <div className="mt-3 text-xs text-[var(--faint)]">Import secret</div>
              {secret ? (
                <div className="mt-1 flex items-center gap-2">
                  <button
                    onClick={() => setShowSecret(!showSecret)}
                    title={showSecret ? "Hide" : "Show"}
                    className="num min-w-0 flex-1 truncate rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-left text-xs"
                  >
                    {showSecret ? secret : "•".repeat(24)}
                  </button>
                  <button
                    onClick={() => copy("secret", secret)}
                    title="Copy secret"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    {copied === "secret" ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
              ) : secretAdminsOnly ? (
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Only admins can see the secret. Ask an admin to set up SyncHub on this computer.
                </p>
              ) : (
                <p className="mt-1 text-xs text-[var(--amber)]">
                  Not set. Add TIJORI_IMPORT_SECRET to the dashboard&apos;s environment
                  variables.
                </p>
              )}
              <p className="mt-2 text-xs text-[var(--faint)]">
                Keep the secret private — don&apos;t paste it in chat or commit it.
              </p>
            </div>
          </div>
        </div>

        {/* T: and archive servers, read in this browser (read only). */}
        <div className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <DriveFolders />
        </div>
    </PageShell>
  );
}
