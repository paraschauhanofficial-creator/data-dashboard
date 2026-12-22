"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import Button from "@/components/ui/Button";
import { authFetch } from "@/lib/auth-fetch";

// SyncHub page: is everything healthy, and how much of Vercel's and
// Supabase's free allowance is being used. Loaded when the page opens (and
// with the button), never on a timer.

type Day = { userCalls: number; syncCalls: number; cpuMs: number; readKB: number; snapKB: number; publishes: number; files?: Record<string, number> };
type Health = {
  index: Record<string, { v: string; at: string; kb: number }>;
  today: Day | null;
  month: { days: number; userCalls: number; syncCalls: number; cpuMs: number; readKB: number; snapKB: number };
  history: { day: string; cpuMs: number; calls: number }[];
  limits: { syncDaily: number; cpuDailyWarnMs: number; cpuMonthMs: number; egressMonthKB: number };
  presence: { lastSeen?: string; version?: string; wake?: boolean; slow?: boolean };
  jobs: Record<string, { at: string; ok: boolean; note?: string }>;
};

// SyncHub's schedule (India time). Shown here; SyncHub keeps its own copy.
const SCHEDULE: { id: string; label: string; when: string; times?: string[]; days?: number[] }[] = [
  { id: "tracker", label: "Production Tracker & time trackers", when: "09:30 and 17:30", times: ["09:30", "17:30"] },
  { id: "teamsList", label: "Teams list", when: "09:00", times: ["09:00"] },
  { id: "tijoriNew", label: "Tijori: new projects", when: "17:30 · 20:30 · 23:30 · 02:30 · 05:30", times: ["02:30", "05:30", "17:30", "20:30", "23:30"] },
  { id: "tijoriFull", label: "Tijori: full read", when: "Mondays 06:00", times: ["06:00"], days: [1] },
  { id: "ivion", label: "IVION", when: "06:00 and 20:00, busy sites hourly", times: ["06:00", "20:00"] },
  { id: "drives", label: "Project drives", when: "10:00 and 17:00", times: ["10:00", "17:00"] },
  { id: "mom", label: "MOM", when: "Weekdays from 20:00, every 10 min until shared", times: ["20:00"], days: [1, 2, 3, 4, 5] },
  { id: "teamsCreate", label: "Team creation", when: "When you click Create team" },
  { id: "teamsPost", label: "Teams report", when: "When you click Share" },
];

const SNAP_LABEL: Record<string, string> = {
  dashboard: "Dashboard",
  timetracking: "Time Tracking",
  ivion: "IVION",
  "ivion-projects": "IVION by project",
  data: "Data",
  todo: "To-do",
  pipeline: "Pipeline",
  scope: "Project scope",
  board: "Oversight board",
  projects: "Projects",
};

// Next time a job runs, in India time.
function nextRun(times?: string[], days?: number[]): string {
  if (!times) return "On demand";
  const IST = 5.5 * 3600_000;
  const now = Date.now();
  for (let d = 0; d < 8; d++) {
    for (const t of [...times].sort()) {
      const [h, m] = t.split(":").map(Number);
      const day = new Date(now + IST);
      day.setUTCDate(day.getUTCDate() + d);
      day.setUTCHours(h, m, 0, 0);
      const at = day.getTime() - IST;
      const wd = new Date(at + IST).getUTCDay();
      if (at > now && (!days || days.includes(wd))) {
        const sameDay = d === 0;
        return `${sameDay ? "Today" : d === 1 ? "Tomorrow" : new Date(at).toLocaleDateString("en-IN", { weekday: "short", timeZone: "Asia/Kolkata" })} ${t}`;
      }
    }
  }
  return "—";
}

const ago = (iso?: string) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
};
const mins = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 60_000).toFixed(1)} min`);
const mb = (kb: number) => (kb < 1024 ? `${Math.round(kb)} KB` : `${(kb / 1024).toFixed(1)} MB`);

function Meter({ label, used, total, text, warn = 0.6, bad = 0.85 }: { label: string; used: number; total: number; text: string; warn?: number; bad?: number }) {
  const f = total ? Math.min(1, used / total) : 0;
  const color = f >= bad ? "var(--red)" : f >= warn ? "var(--amber)" : "var(--green)";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-[var(--muted)]">{label}</span>
        <span className="num text-[var(--text)]">{text}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
        <div className="h-full rounded-full" style={{ width: `${Math.max(2, f * 100)}%`, backgroundColor: color }} />
      </div>
    </div>
  );
}

export default function SyncHubHealth() {
  const [h, setH] = useState<Health | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    const res = await authFetch("/api/synchub/health").catch(() => null);
    setBusy(false);
    if (res?.ok) {
      setH(await res.json());
      setErr(null);
    } else setErr("Could not load SyncHub's health.");
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const rebuildAll = async () => {
    setRebuilding(true);
    const res = await authFetch("/api/synchub/health", { method: "POST" }).catch(() => null);
    setRebuilding(false);
    if (res?.ok) {
      const b = await res.json().catch(() => ({}));
      const errs = Object.entries((b.errors || {}) as Record<string, string>);
      setErr(errs.length ? `Not built: ${errs.map(([k, v]) => `${SNAP_LABEL[k] || k} (${v})`).join("; ")}` : null);
      load();
    } else setErr(res?.status === 401 ? "Only an admin can rebuild the saved results." : `Rebuild failed (${res?.status ?? "no answer"}).`);
  };

  const t = h?.today;
  const m = h?.month;
  // Month estimate: this month's average day so far × 30 (measured since the meter started).
  const monthCpu = m ? (m.cpuMs / Math.max(1, m.days)) * 30 : 0;
  // Supabase egress: what the server read, plus pages downloading changed results
  // (estimated as 3 devices per saved result written).
  const monthEgressKB = m ? ((m.readKB + m.snapKB * 3) / Math.max(1, m.days)) * 30 : 0;

  return (
    <div className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Health and usage</h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">Vercel and Supabase use, SyncHub&apos;s schedule and the pages&apos; saved results.</p>
        </div>
        <Button onClick={load} disabled={busy}>
          <RefreshCw size={14} className={busy ? "animate-spin motion-reduce:animate-none" : ""} />
          Check now
        </Button>
      </div>
      {err && <p className="mt-3 text-sm text-[var(--red)]">{err}</p>}
      {h && (
        <>
          {/* Budget */}
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <div className="space-y-3">
              <Meter label="Vercel CPU, this month (estimate)" used={monthCpu} total={h.limits.cpuMonthMs} text={`${mins(monthCpu)} of ${mins(h.limits.cpuMonthMs)}`} />
              <Meter label="Vercel CPU, today" used={t?.cpuMs || 0} total={h.limits.cpuDailyWarnMs} text={mins(t?.cpuMs || 0)} />
              <Meter label="Supabase egress from now on, per month (estimate)" used={monthEgressKB} total={h.limits.egressMonthKB} text={`${mb(monthEgressKB)} of 5 GB`} />
              <p className="text-xs text-[var(--faint)]">
                Estimates from {h.month.days < 1 ? `the last ${Math.round(h.month.days * 24)} hours` : `${h.month.days.toFixed(1)} days`} of use; they settle after a few days. Supabase&apos;s own Usage page has the exact figures.
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-[var(--muted)]">Page calls today</dt>
              <dd className="num text-right">{t?.userCalls ?? 0}</dd>
              <dt className="text-[var(--muted)]">SyncHub calls today</dt>
              <dd className="num text-right">
                {t?.syncCalls ?? 0} <span className="text-[var(--faint)]">/ {h.limits.syncDaily}</span>
              </dd>
              <dt className="text-[var(--muted)]">Saved results built today</dt>
              <dd className="num text-right">{t?.publishes ?? 0}</dd>
              <dt className="text-[var(--muted)]">Read from Supabase today</dt>
              <dd className="num text-right">{mb(t?.readKB || 0)}</dd>
              <dt className="text-[var(--muted)]">Mode</dt>
              <dd className={`text-right ${h.presence.slow ? "text-[var(--amber)]" : "text-[var(--green)]"}`}>{h.presence.slow ? "Slow (daily limit reached)" : "Normal"}</dd>
            </dl>
          </div>

          {/* What the reads were today, biggest first */}
          {t?.files && Object.keys(t.files).length > 0 && (
            <div className="mt-4 text-xs">
              <p className="text-[var(--muted)]">Read from Supabase today, by file</p>
              <ul className="mt-1.5 grid gap-x-6 gap-y-0.5 sm:grid-cols-2">
                {Object.entries(t.files)
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 8)
                  .map(([f, kb]) => (
                    <li key={f} className="flex justify-between gap-3">
                      <span className="truncate text-[var(--muted)]">{f}</span>
                      <span className="num">{mb(kb)}</span>
                    </li>
                  ))}
              </ul>
            </div>
          )}

          {/* Connection */}
          <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 border-t border-[var(--border)] pt-4 text-sm">
            <span>
              <span className="text-[var(--muted)]">SyncHub </span>
              {h.presence.version || "?"} · checked in {ago(h.presence.lastSeen)}
            </span>
            <span className={h.presence.wake ? "text-[var(--green)]" : "text-[var(--amber)]"}>
              {h.presence.wake ? "Instant wake connected" : "Instant wake not connected: SyncHub checks every 15 min"}
            </span>
          </div>

          {/* Schedule: a table on wide screens, stacked on phones */}
          <div className="mt-5">
            <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1.2fr)] gap-3 pb-2 text-xs text-[var(--faint)] md:grid">
              <span>Job</span>
              <span>Runs</span>
              <span>Next</span>
              <span>Last result</span>
            </div>
            <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)] md:border-t-0">
              {SCHEDULE.map((j) => {
                const r = h.jobs?.[j.id];
                return (
                  <li key={j.id} className="grid gap-1 py-2 text-sm md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1.2fr)] md:gap-3">
                    <span className="font-medium md:font-normal">{j.label}</span>
                    <span className="text-[var(--muted)]">{j.when}</span>
                    <span className="num text-[var(--muted)]">
                      <span className="text-[var(--faint)] md:hidden">Next: </span>
                      {nextRun(j.times, j.days)}
                    </span>
                    <span>
                      {r ? (
                        <span className={r.ok ? "text-[var(--green)]" : "text-[var(--red)]"}>
                          {r.ok ? "OK" : "Failed"} <span className="text-[var(--faint)]">· {ago(r.at)}</span>
                          {r.note && <span className="block text-xs text-[var(--muted)]">{r.note}</span>}
                        </span>
                      ) : (
                        <span className="text-[var(--faint)]">Not reported yet</span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Saved results */}
          <div className="mt-5 border-t border-[var(--border)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[var(--muted)]">Saved results: worked out once after each change; pages read them directly.</p>
              <Button onClick={rebuildAll} disabled={rebuilding}>
                {rebuilding ? "Rebuilding…" : "Rebuild all"}
              </Button>
            </div>
            <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
              {Object.keys(SNAP_LABEL).map((k) => {
                const e = h.index?.[k];
                return (
                  <li key={k} className="flex justify-between gap-3">
                    <span>{SNAP_LABEL[k]}</span>
                    <span className="num text-[var(--muted)]">{e ? `${ago(e.at)} · ${e.kb} KB` : "not built yet"}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
