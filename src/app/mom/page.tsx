"use client";

import ProjectText from "@/components/ProjectText";
import SubTabs, { TEAMS_TABS } from "@/components/ui/SubTabs";
import { useCallback, useEffect, useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy, ExternalLink, Play, RefreshCw } from "lucide-react";
import Button from "@/components/ui/Button";
import Pill, { type Tone } from "@/components/ui/Pill";
import { PageShell, Panel, EmptyState } from "@/components/ui/Page";
import { authFetch } from "@/lib/auth-fetch";
import { everyWhileVisible } from "@/lib/every-while-visible";

// MOM: minutes of the daily Project Discussion Call. SyncHub reads the
// meeting's recap once Teams has it, builds MOM-DDMMYY.docx from the previous
// MOM and shares it in Project Overview Call. Monday to Friday only.

type Task = { title: string; text: string };
type Note = { level: 0 | 1; title: string; text: string };
type Day = {
  date: string;
  status: "waiting" | "working" | "built" | "shared" | "failed" | "missed" | "skipped" | "manual";
  step?: string;
  momNo?: string;
  fileName?: string;
  webUrl?: string;
  orgUrl?: string;
  previous?: string;
  followUpFor?: string;
  recapLabel?: string;
  tasks?: Task[];
  notes?: Note[];
  prevTasks?: { text: string; done: boolean | null }[];
  error?: string;
  sharedAt?: string;
  byHand?: boolean;
  updatedAt: string;
};
type Chat = { title: string; thread: string };
type Settings = { enabled: boolean; account: string; recapChat: Chat; postChat: Chat; meetingStart: string; meetingEnd: string };
type Data = { settings: Settings; days: Day[]; due: string | null; dueFile: string | null; now: string };

const STATUS: Record<Day["status"], { label: string; tone: Tone }> = {
  waiting: { label: "Waiting for the recap", tone: "amber" },
  working: { label: "Working on it", tone: "blue" },
  built: { label: "Made, not shared yet", tone: "amber" },
  shared: { label: "Shared", tone: "green" },
  failed: { label: "Not shared", tone: "red" },
  missed: { label: "No MOM", tone: "red" },
  skipped: { label: "No meeting", tone: "neutral" },
  manual: { label: "Made by hand", tone: "neutral" },
};

const dayLabel = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const shortDay = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const time = (iso?: string) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

function CopyLink({ url, label }: { url: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(url).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
    >
      {done ? <Check size={13} /> : <Copy size={13} />}
      {done ? "Copied" : label}
    </button>
  );
}

function Links({ day }: { day: Day }) {
  if (!day.webUrl && !day.orgUrl) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {day.webUrl && (
        <a
          href={day.webUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
        >
          <ExternalLink size={13} /> Open {day.fileName}
        </a>
      )}
      {day.orgUrl && <CopyLink url={day.orgUrl} label="Copy BIMstream link (view & edit)" />}
    </div>
  );
}

function Contents({ day }: { day: Day }) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div>
        <h3 className="mb-2 text-sm font-medium text-[var(--text)]">
          Follow-up tasks{day.followUpFor ? ` for ${shortDay(day.followUpFor)}` : ""}{" "}
          <span className="text-[var(--faint)]">{day.tasks?.length ?? 0}</span>
        </h3>
        {day.tasks?.length ? (
          <ol className="space-y-2 text-sm">
            {day.tasks.map((t, i) => (
              <li key={i} className="leading-snug text-[var(--muted)]">
                <span className="font-medium text-[var(--text)]">{t.title}:</span> <ProjectText text={t.text} />
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-[var(--faint)]">Read from the recap when the MOM is made.</p>
        )}
        {!!day.prevTasks?.length && (
          <>
            <h3 className="mb-2 mt-5 text-sm font-medium text-[var(--text)]">
              Carried from {day.previous?.replace(/\.docx$/, "") || "the previous MOM"}{" "}
              <span className="text-[var(--faint)]">
                {day.prevTasks.filter((t) => t.done).length} of {day.prevTasks.length} done
              </span>
            </h3>
            <ul className="space-y-1.5 text-sm">
              {day.prevTasks.map((t, i) => (
                <li key={i} className="flex gap-2 leading-snug">
                  <span className={t.done ? "text-[var(--green)]" : "text-[var(--faint)]"}>{t.done ? "☒" : "☐"}</span>
                  <span className={t.done ? "text-[var(--faint)]" : "text-[var(--muted)]"}>
                    <ProjectText text={t.text} />
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div>
        <h3 className="mb-2 text-sm font-medium text-[var(--text)]">Meeting notes</h3>
        {day.notes?.length ? (
          <ul className="space-y-1.5 text-sm">
            {day.notes.map((n, i) =>
              n.level === 0 ? (
                <li key={i} className="pt-2 font-medium text-[var(--text)] first:pt-0">
                  {n.title}
                </li>
              ) : (
                <li key={i} className="ml-3 leading-snug text-[var(--muted)]">
                  <span className="text-[var(--text)]">{n.title}:</span> <ProjectText text={n.text} />
                </li>
              )
            )}
          </ul>
        ) : (
          <p className="text-sm text-[var(--faint)]">—</p>
        )}
      </div>
    </div>
  );
}

export default function MomPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // The latest meeting's tasks and notes: shown only when asked.
  const [dueOpen, setDueOpen] = useState(false);

  // A refresh that fails (offline, server restarting) keeps what is shown;
  // the next one, 20 seconds later, tries again.
  const load = useCallback(async () => {
    try {
      const r = await authFetch("/api/mom");
      if (!r) return;
      if (!r.ok) {
        setError(`Could not load (${r.status})`);
        return;
      }
      setData(await r.json());
      setError(null);
    } catch {
      // Network hiccup: keep the last data.
    }
  }, []);

  useEffect(() => {
    load();
    return everyWhileVisible(load, 0);
  }, [load]);

  const act = async (body: object) => {
    setBusy(true);
    try {
      const r = await authFetch("/api/mom", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r && !r.ok) {
        const j = await r.json().catch(() => ({}));
        setError(j.error || `Failed (${r.status})`);
      } else setError(null);
      await load();
    } catch {
      setError("Could not reach the dashboard. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const s = data?.settings;
  const due = data?.due || null;
  const dueDay: Day | null = due ? data!.days.find((d) => d.date === due) || { date: due, status: "waiting", fileName: data!.dueFile || undefined, updatedAt: "" } : null;
  const past = (data?.days || []).filter((d) => d.date !== due);

  return (
    <PageShell
      title="MOM"
      subtitle={
        s ? (
          <>
            Minutes of the {s.recapChat.title} ({s.meetingStart}–{s.meetingEnd} IST, Monday to Friday), shared in {s.postChat.title}
          </>
        ) : (
          "Minutes of the daily discussion call"
        )
      }
      action={
        <Button onClick={load}>
          <RefreshCw size={15} /> Refresh
        </Button>
      }
    >
      <SubTabs tabs={TEAMS_TABS} active="mom" label="Teams" />
      {error && <p className="mb-4 rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-4 py-2.5 text-sm text-[var(--red)]">{error}</p>}

      <Panel className="mb-6 p-5">
        {!data ? (
          <p className="text-sm text-[var(--muted)]">Loading…</p>
        ) : dueDay ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs text-[var(--faint)]">Meeting</p>
                <h2 className="text-lg font-semibold text-[var(--text)]">{dayLabel(dueDay.date)}</h2>
                <p className="mt-0.5 text-sm text-[var(--muted)]">
                  {dueDay.fileName || data.dueFile}
                  {dueDay.momNo ? ` · ${dueDay.momNo}` : ""}
                  {dueDay.followUpFor ? ` · follow-ups for ${shortDay(dueDay.followUpFor)}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Pill tone={STATUS[dueDay.status].tone}>{STATUS[dueDay.status].label}</Pill>
                {dueDay.status !== "shared" && dueDay.status !== "manual" && (
                  <Button variant="primary" disabled={busy || dueDay.status === "working"} onClick={() => act({ run: dueDay.date })}>
                    <Play size={15} /> {dueDay.status === "built" ? "Share now" : "Make & share now"}
                  </Button>
                )}
                {dueDay.status === "shared" && (
                  <Button
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Share ${dueDay.fileName || "this MOM"} in Project Overview Call again? SyncHub checks the chat first and won't post it twice.`))
                        act({ reshare: dueDay.date });
                    }}
                  >
                    Not in the chat? Share again
                  </Button>
                )}
                {["waiting", "failed"].includes(dueDay.status) && (
                  <Button disabled={busy} onClick={() => act({ skip: dueDay.date })}>
                    No meeting this day
                  </Button>
                )}
                {dueDay.status === "skipped" && (
                  <Button disabled={busy} onClick={() => act({ unskip: dueDay.date })}>
                    There was a meeting
                  </Button>
                )}
              </div>
            </div>
            {(dueDay.step || dueDay.error) && (
              <p className={`text-sm ${dueDay.error ? "text-[var(--red)]" : "text-[var(--muted)]"}`}>{dueDay.error || dueDay.step}</p>
            )}
            {dueDay.status === "shared" && (
              <p className="text-sm text-[var(--muted)]">
                Shared in {s?.postChat.title}
                {dueDay.byHand ? " (posted by hand)" : dueDay.sharedAt ? ` on ${time(dueDay.sharedAt)}` : ""}.
              </p>
            )}
            <Links day={dueDay} />
            {!!(dueDay.tasks?.length || dueDay.notes?.length) && (
              <>
                <button
                  type="button"
                  aria-expanded={dueOpen}
                  onClick={() => setDueOpen(!dueOpen)}
                  className="inline-flex items-center gap-1.5 text-sm text-[var(--muted)] hover:text-[var(--text)]"
                >
                  {dueOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  {dueOpen ? "Hide details" : "Show details"}
                  <span className="text-[var(--faint)]">
                    · {dueDay.tasks?.length ?? 0} follow-up tasks
                    {dueDay.prevTasks?.length ? ` · ${dueDay.prevTasks.filter((t) => t.done).length} of ${dueDay.prevTasks.length} carried tasks done` : ""}
                    {dueDay.notes?.length ? ` · ${dueDay.notes.filter((n) => n.level === 0).length} topics` : ""}
                  </span>
                </button>
                {dueOpen && <Contents day={dueDay} />}
              </>
            )}
          </div>
        ) : (
          <div>
            <h2 className="text-base font-semibold text-[var(--text)]">Nothing to make right now</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              The next MOM is made after the next working day&apos;s meeting ends ({s?.meetingEnd} IST), as soon as Teams has its recap.
            </p>
          </div>
        )}
      </Panel>

      <Panel>
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
          <h2 className="text-sm font-medium text-[var(--text)]">Earlier days</h2>
          <span className="text-xs text-[var(--faint)]">{past.length}</span>
        </div>
        {!past.length ? (
          <EmptyState title="No MOMs recorded yet">Each meeting day appears here once SyncHub starts on it.</EmptyState>
        ) : (
          <ul>
            {past.map((d) => {
              const isOpen = open === d.date;
              return (
                <li key={d.date} className="border-b border-[var(--border)] last:border-b-0">
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : d.date)}
                    className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-[var(--surface-2)]"
                  >
                    {isOpen ? <ChevronDown size={15} className="text-[var(--faint)]" /> : <ChevronRight size={15} className="text-[var(--faint)]" />}
                    <span className="w-36 shrink-0 text-sm text-[var(--text)]">{shortDay(d.date)}</span>
                    <span className="w-40 shrink-0 truncate text-sm text-[var(--muted)]">{d.fileName}</span>
                    <span className="hidden w-24 shrink-0 text-sm text-[var(--faint)] sm:block">{d.momNo || ""}</span>
                    <span className="hidden flex-1 truncate text-sm text-[var(--faint)] md:block">
                      {d.tasks?.length ? `${d.tasks.length} follow-up tasks` : d.error || ""}
                    </span>
                    <Pill tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Pill>
                  </button>
                  {isOpen && (
                    <div className="space-y-4 px-5 pb-5 pl-12">
                      {d.error && <p className="text-sm text-[var(--red)]">{d.error}</p>}
                      {d.status === "shared" && (
                        <p className="text-sm text-[var(--muted)]">
                          {d.byHand ? "Posted by hand." : d.sharedAt ? `Shared on ${time(d.sharedAt)}.` : "Shared."}
                        </p>
                      )}
                      <Links day={d} />
                      {(d.tasks?.length || d.notes?.length) ? <Contents day={d} /> : null}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      {s && (
        <Panel className="mt-6 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-[var(--muted)]">
              <p>
                Runs in the Chrome profile signed in as <span className="text-[var(--text)]">{s.account}</span>. The MOM is posted with the link people in
                BIMstream Inc can view and edit. Only people signed in with a BIMstream Inc account can open it.
              </p>
              <p className="mt-1 text-[var(--faint)]">
                It starts when Teams shows &quot;Recap ready: {s.recapChat.title}&quot; for that day, then checks the recap&apos;s date again before reading it.
                Only the latest meeting is ever made, until the next meeting starts. A day without a MOM is never made later on its own.
              </p>
            </div>
            <Button disabled={busy} onClick={() => act({ settings: { enabled: !s.enabled } })}>
              {s.enabled ? "Pause automatic MOM" : "Turn automatic MOM on"}
            </Button>
          </div>
        </Panel>
      )}
    </PageShell>
  );
}
