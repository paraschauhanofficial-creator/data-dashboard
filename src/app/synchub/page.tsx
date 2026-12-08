"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Navbar from "@/components/Navbar";
import HeaderActions from "@/components/HeaderActions";
import Button from "@/components/ui/Button";
import { Plug, Check, X } from "lucide-react";

type Source = {
  id?: string;
  kind: string;
  name: string;
  url: string;
  enabled: boolean;
};

// The sources SyncHub knows about today. More can be added in future.
const DEFAULT_SOURCES: Source[] = [
  { kind: "tijori", name: "Tijori", url: "https://tijori.cerqa.cloud/projects", enabled: true },
  { kind: "navvis", name: "NavVis / IVION", url: "", enabled: true },
  { kind: "teams", name: "Microsoft Teams", url: "https://teams.microsoft.com", enabled: true },
];

export default function SyncHubPage() {
  const router = useRouter();
  const [authLoading, setAuthLoading] = useState(true);
  const [sources, setSources] = useState<Source[]>(DEFAULT_SOURCES);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    checkAuth();
  }, []);

  async function checkAuth() {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      router.push("/login");
      return;
    }
    await load();
    setAuthLoading(false);
  }

  async function load() {
    const { data, error } = await supabase
      .from("synchub_sources")
      .select("*")
      .order("name");

    if (error) {
      // Table not created yet.
      setNeedsSetup(true);
      return;
    }

    setNeedsSetup(false);
    if (data && data.length > 0) {
      // Merge stored rows over the known defaults (keeps order & new kinds).
      const byKind: Record<string, Source> = {};
      DEFAULT_SOURCES.forEach((s) => (byKind[s.kind] = { ...s }));
      data.forEach((r: any) => (byKind[r.kind] = r));
      setSources(Object.values(byKind));
    }
  }

  function update(kind: string, patch: Partial<Source>) {
    setSources((prev) =>
      prev.map((s) => (s.kind === kind ? { ...s, ...patch } : s))
    );
    setSaved(false);
  }

  async function save() {
    setSaving(true);
    const rows = sources.map((s) => ({
      kind: s.kind,
      name: s.name,
      url: s.url,
      enabled: s.enabled,
    }));
    const { error } = await supabase
      .from("synchub_sources")
      .upsert(rows, { onConflict: "kind" });
    setSaving(false);
    if (error) {
      setNeedsSetup(true);
      return;
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  if (authLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-[var(--muted)]">
        <span className="text-sm">Loading…</span>
      </main>
    );
  }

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
              Connect your sources. The SyncHub browser extension reads these and
              keeps the dashboard in sync.
            </p>
          </div>
          <HeaderActions />
        </div>

        <div className="mb-8">
          <Navbar />
        </div>

        {needsSetup && (
          <div className="mb-6 rounded-xl border border-[var(--amber)]/40 bg-[var(--amber)]/10 p-4 text-sm text-[var(--amber)]">
            One-time setup needed: run <span className="num">synchub_setup.sql</span>{" "}
            in your Supabase SQL editor to create the SyncHub table, then reload
            this page.
          </div>
        )}

        <div className="max-w-3xl rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <div className="border-b border-[var(--border)] px-6 py-4">
            <h2 className="text-sm font-semibold">Connected sources</h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {sources.length} sources · more can be added later.
            </p>
          </div>

          <div className="divide-y divide-[var(--border)]">
            {sources.map((s) => (
              <div
                key={s.kind}
                className="flex flex-col gap-3 px-6 py-4 md:flex-row md:items-center"
              >
                <div className="w-40 shrink-0">
                  <div className="text-sm font-medium">{s.name}</div>
                  <div className="num text-xs text-[var(--faint)]">{s.kind}</div>
                </div>

                <input
                  value={s.url}
                  onChange={(e) => update(s.kind, { url: e.target.value })}
                  placeholder="https://…"
                  className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                />

                <button
                  onClick={() => update(s.kind, { enabled: !s.enabled })}
                  className={`flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                    s.enabled
                      ? "border-[var(--green)]/40 text-[var(--green)]"
                      : "border-[var(--border)] text-[var(--faint)]"
                  }`}
                >
                  {s.enabled ? <Check size={14} /> : <X size={14} />}
                  {s.enabled ? "Connected" : "Off"}
                </button>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between border-t border-[var(--border)] px-6 py-4">
            <span className="text-xs text-[var(--muted)]">
              {saved ? "Saved — the extension will pick this up on its next sync." : ""}
            </span>
            <Button variant="primary" onClick={save}>
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </div>

        <p className="mt-6 max-w-3xl text-xs leading-relaxed text-[var(--faint)]">
          Tijori syncing is live today. NavVis and Teams readers are coming next.
          The extension reads these sites in your own signed-in browser and sends
          only project data to this dashboard — never your passwords.
        </p>
      </div>
    </main>
  );
}
