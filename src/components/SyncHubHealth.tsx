"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import Button from "@/components/ui/Button";
import { authFetch } from "@/lib/auth-fetch";
import { subscribeUpdates } from "@/lib/use-snapshot";
import type { SignIns } from "@/lib/signins";

// SyncHub page: is everything healthy, and how much of Vercel's and
// Supabase's free allowance is being used. Loaded when the page opens (and
// with the button), never on a timer.

type Day = { userCalls: number; syncCalls: number; accCalls?: number; cpuMs: number; readKB: number; snapKB: number; publishes: number; files?: Record<string, number> };
type Health = {
  index: Record<string, { v: string; at: string; kb: number }>;
  today: Day | null;
  month: { days: number; userCalls: number; syncCalls: number; cpuMs: number; readKB: number; snapKB: number };
  history: { day: string; cpuMs: number; calls: number }[];
  limits: { syncDaily: number; cpuDailyWarnMs: number; cpuMonthMs: number; egressMonthKB: number };
  presence: { lastSeen?: string; version?: string; wake?: boolean; slow?: boolean };
  jobs: Record<string, { at: string; ok: boolean; note?: string }>;
  paused: { at: string; by: string } | null;
  supabase: SupabaseUsage | null;
  signins: SignIns | null;
};
type SbMeter = { total: number; days: { day: string; q: number }[]; breakdown: { key: string; q: number }[] };
type SupabaseUsage = {
  ok: boolean;
  error?: string;
  from: string;
  to: string;
  cycle: boolean;
  egress?: SbMeter;
  logs?: SbMeter;
  storage?: SbMeter;
  limits: { egressBytes: number; logsBytes: number; storageBytes: number };
};

// SyncHub's schedule (India time). Shown here; SyncHub keeps its own copy.
const SCHEDULE: { id: string; label: string; when: string; times?: string[]; days?: number[] }[] = [
  { id: "tracker", label: "Production Tracker & time trackers", when: "09:30 and 17:30", times: ["09:30", "17:30"] },
  { id: "teamsList", label: "Teams list", when: "09:00", times: ["09:00"] },
  { id: "tijoriNew", label: "Tijori: new projects", when: "17:30 · 20:30 · 23:30 · 02:30 · 05:30", times: ["02:30", "05:30", "17:30", "20:30", "23:30"] },
  { id: "tijoriFull", label: "Tijori: full read", when: "Mondays 06:00", times: ["06:00"], days: [1] },
  { id: "ivion", label: "IVION", when: "06:00 and 20:00, busy sites hourly", times: ["06:00", "20:00"] },
  { id: "drives", label: "Project drives", when: "10:00 and 17:00", times: ["10:00", "17:00"] },
  { id: "acc", label: "ACC (backup folders)", when: "10:30 and 18:00", times: ["10:30", "18:00"] },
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
const gb = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`);
const dayLabel = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short" });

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
  const [pauseAsk, setPauseAsk] = useState(false);
  const [pausing, setPausing] = useState(false);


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

  // Sign-ins follow SyncHub's check-ins while the page is open (at most once a minute).
  useEffect(() => {
    let last = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      last = Date.now();
      const res = await authFetch("/api/synchub/health?part=signins").catch(() => null);
      if (!res?.ok) return;
      const b = (await res.json().catch(() => null)) as { signins?: SignIns } | null;
      if (b?.signins) setH((prev) => (prev ? { ...prev, signins: b.signins! } : prev));
    };
    const off = subscribeUpdates((names) => {
      if (!names.includes("presence")) return;
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), Math.max(2000, 60_000 - (Date.now() - last)));
    });
    return () => {
      off?.();
      clearTimeout(timer);
    };
  }, []);

  const setPaused = async (paused: boolean) => {
    setPausing(true);
    setPauseAsk(false);
    const res = await authFetch("/api/synchub/pause", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paused }) }).catch(() => null);
    setPausing(false);
    if (res?.ok) load();
    else setErr(paused ? "Could not pause SyncHub." : "Could not resume SyncHub.");
  };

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
  // Supabase egress, an upper bound: what the server downloaded (counted
  // before Supabase's own compression on the wire, so the real figure is
  // lower). Pages' downloads of changed saved results are small and not
  // counted. Supabase's Usage page has the billed figure.
  const monthEgressKB = m ? (m.readKB / Math.max(0.25, m.days)) * 30 : 0;

  return (
    <div className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Health and usage</h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">Vercel and Supabase use, SyncHub&apos;s schedule and the pages&apos; saved results.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {h &&
            (h.paused ? (
              <Button variant="primary" onClick={() => setPaused(false)} disabled={pausing}>
                {pausing ? "Resuming…" : "Resume SyncHub"}
              </Button>
            ) : pauseAsk ? (
              <>
                <Button onClick={() => setPaused(true)} disabled={pausing}>
                  {pausing ? "Pausing…" : "Yes, pause everywhere"}
                </Button>
                <Button onClick={() => setPauseAsk(false)}>Cancel</Button>
              </>
            ) : (
              <Button onClick={() => setPauseAsk(true)}>Pause SyncHub</Button>
            ))}
          <Button onClick={load} disabled={busy}>
            <RefreshCw size={14} className={busy ? "animate-spin motion-reduce:animate-none" : ""} />
            Check now
          </Button>
        </div>
      </div>
      {pauseAsk && <p className="mt-2 text-sm text-[var(--amber)]">Pausing stops every SyncHub (every profile and computer): no reads, Teams posts, team creation or MOM until you resume it here. A run already in progress finishes first.</p>}
      {err && <p className="mt-3 text-sm text-[var(--red)]">{err}</p>}
      {h && (
        <>
          {h.paused && (
            <p className="mt-4 rounded-lg border border-[var(--amber)]/40 bg-[var(--amber)]/10 px-3 py-2 text-sm">
              SyncHub is paused everywhere, since {new Date(h.paused.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })} by {h.paused.by}. Nothing is read or posted until you resume it.
            </p>
          )}

          {h.signins && <SignInsBlock s={h.signins} />}

          {/* Supabase's own figures for the whole organisation */}
          <SupabaseBlock s={h.supabase} />

          {/* Budget */}
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <div className="space-y-3">
              <Meter label="Vercel CPU, this month (estimate)" used={monthCpu} total={h.limits.cpuMonthMs} text={`${mins(monthCpu)} of ${mins(h.limits.cpuMonthMs)}`} />
              <Meter label="Vercel CPU, today" used={t?.cpuMs || 0} total={h.limits.cpuDailyWarnMs} text={mins(t?.cpuMs || 0)} />
              <Meter label="Supabase reads at today's pace, per month (upper bound)" used={monthEgressKB} total={h.limits.egressMonthKB} text={`${mb(monthEgressKB)} of 5 GB`} />
              <p className="text-xs text-[var(--faint)]">
                Projected from {h.month.days < 1 ? `the last ${Math.round(h.month.days * 24)} hours` : `${h.month.days.toFixed(1)} days`} of use, counted before Supabase compresses the data, so the real egress is lower. Supabase&apos;s Usage page has the billed figure.
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-[var(--muted)]">Page calls today</dt>
              <dd className="num text-right">{t?.userCalls ?? 0}</dd>
              <dt className="text-[var(--muted)]">SyncHub calls today</dt>
              <dd className="num text-right">
                {t?.syncCalls ?? 0} <span className="text-[var(--faint)]">/ {h.limits.syncDaily}</span>
              </dd>
              <dt className="text-[var(--muted)]">ACC backup calls today</dt>
              <dd className="num text-right">{t?.accCalls ?? 0}</dd>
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

// Supabase's billed usage (the whole organisation, every project in it).
function SupabaseBlock({ s }: { s: SupabaseUsage | null }) {
  if (!s)
    return (
      <p className="mt-4 text-xs text-[var(--faint)]">
        Supabase&apos;s own usage figures appear here once SUPABASE_USAGE_TOKEN and SUPABASE_ORG_SLUG are set on Vercel (a read-only usage token).
      </p>
    );
  if (!s.ok) return <p className="mt-4 text-xs text-[var(--red)]">Supabase usage: {s.error}</p>;
  const period = s.cycle ? `since ${dayLabel(s.from.slice(0, 10))} (this billing cycle)` : "last 30 days";
  const days = (s.egress?.days || []).slice(-14);
  const top = Math.max(1, ...days.map((d) => d.q));
  return (
    <div className="mt-4 rounded-lg border border-[var(--border)] p-3">
      <p className="text-xs text-[var(--muted)]">Supabase, whole organisation, {period}: the billed figures</p>
      <div className="mt-2 grid gap-3 md:grid-cols-3">
        {s.egress && <Meter label="Egress" used={s.egress.total} total={s.limits.egressBytes} text={`${gb(s.egress.total)} of 5 GB`} />}
        {s.logs && <Meter label="Log ingestion" used={s.logs.total} total={s.limits.logsBytes} text={`${gb(s.logs.total)} of 1 GB`} warn={0.6} bad={1} />}
        {s.storage && <Meter label="File storage" used={s.storage.total} total={s.limits.storageBytes} text={`${gb(s.storage.total)} of 1 GB`} />}
      </div>
      {days.length > 0 && (
        <div className="mt-3">
          <p className="text-[11px] text-[var(--faint)]">Egress per day</p>
          <div className="mt-1 flex h-14 items-end gap-1" role="img" aria-label="Supabase egress per day">
            {days.map((d) => (
              <span key={d.day} title={`${dayLabel(d.day)}: ${gb(d.q)}`} className="flex-1 rounded-t bg-[var(--accent)]/70" style={{ height: `${Math.max(3, (d.q / top) * 100)}%` }} />
            ))}
          </div>
          <div className="mt-0.5 flex justify-between text-[10px] text-[var(--faint)]">
            <span>{dayLabel(days[0].day)}</span>
            <span>{dayLabel(days[days.length - 1].day)}</span>
          </div>
        </div>
      )}
      {s.egress && s.egress.breakdown.length > 0 && (
        <p className="mt-2 text-[11px] text-[var(--muted)]">
          By service: {s.egress.breakdown.sort((a, b) => b.q - a.q).map((b) => `${b.key} ${gb(b.q)}`).join(" · ")}
        </p>
      )}
    </div>
  );
}

// Sites SyncHub works in, and whether each is signed in (newest evidence wins).
const STATE_LOOK: Record<string, { text: string; color: string }> = {
  in: { text: "Signed in", color: "var(--green)" },
  out: { text: "Signed out", color: "var(--red)" },
  off: { text: "Turned off", color: "var(--faint)" },
  unknown: { text: "Not checked", color: "var(--faint)" },
};

function SignInsBlock({ s }: { s: SignIns }) {
  const n = s.out.length;
  return (
    <div className="mt-5">
      {n > 0 && (
        <div role="alert" className="mb-4 rounded-lg border border-[var(--red)]/45 bg-[var(--red)]/10 px-3.5 py-3 text-sm">
          <p className="font-semibold text-[var(--red)]">
            Signed out of {n === 1 ? "1 site" : `${n} sites`}: {s.out.join(", ")}
          </p>
          <p className="mt-1 text-[var(--muted)]">
            SyncHub can&apos;t read or post there until you sign in again in the Chrome profile it runs in on the office PC. This clears by itself at SyncHub&apos;s next check-in.
          </p>
        </div>
      )}
      <p className="text-xs text-[var(--faint)]">
        Sign-ins SyncHub uses
        {s.stale && <span className="text-[var(--amber)]"> · SyncHub last checked in {ago(s.lastSeen)}, so these may be out of date</span>}
      </p>
      <ul className="mt-1.5 divide-y divide-[var(--border)] border-y border-[var(--border)]">
        {s.rows.map((r) => {
          const look = STATE_LOOK[r.state] || STATE_LOOK.unknown;
          const out = r.state === "out";
          return (
            <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2.5 text-sm md:grid-cols-[minmax(0,1.1fr)_8.5rem_minmax(0,1.8fr)_7.5rem]">
              <div className="min-w-0">
                <p className="font-medium">{r.name}</p>
                <p className="text-xs text-[var(--faint)]">{r.uses}</p>
              </div>
              <span className="col-start-1 flex items-center gap-2 md:col-start-auto" style={{ color: look.color }}>
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: look.color, boxShadow: out ? "0 0 0 3px color-mix(in srgb, var(--red) 22%, transparent)" : undefined }} />
                {look.text}
              </span>
              <span className="col-span-2 text-[var(--muted)] md:col-span-1">
                {r.why}
                {r.at && <span className="text-[var(--faint)]"> · {ago(r.at)}</span>}
              </span>
              <a
                href={r.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`col-start-2 row-start-1 justify-self-end whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs md:col-start-auto md:row-start-auto ${
                  out ? "border-[var(--red)]/50 bg-[var(--red)]/15 text-[var(--text)]" : "border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]"
                }`}
              >
                {out ? `Open ${r.name.split(" ")[0] === "Microsoft" ? "Teams" : r.name.split(" ")[0]}` : "Open"}
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
