"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import Pill from "@/components/ui/Pill";
import { CountUp, DayBars, Donut, StageBar, type Slice } from "@/components/dashboard/Charts";
import BoardStrip from "@/components/dashboard/BoardStrip";

// The Dashboard's summary of Tijori, Teams and IVION (from /api/dashboard).

// ---------------------------------------------------------------------------

export type Summary = {
  now: string;
  tijori: {
    updatedAt: string | null;
    total: number;
    working: number;
    byStatus: Record<string, number>;
    recentProjects: { no: string; name?: string; client?: string; status?: string; added?: string; teamState: string }[];
    trackers: { evaluated: number; complete: number; withIssues: number; noTracker: number; hours: number; readAt: string | null };
  };
  teams: { active: number; archived: number; none: number; unknown: number; readAt: string | null; noTeamWorking: { no: string; name?: string; status?: string }[]; noTeamWorkingCount?: number };
  ivion: null | {
    readAt: string | null;
    scan?: { startedAt?: string; finishedAt?: string; done?: number; total?: number } | null;
    sites: number;
    published: number;
    newToday: number;
    linked: number;
    stage: { uploading: number; ready: number; processing: number; processed: number; dm?: number; added: number };
    live?: number;
    unloaded?: number;
    empty?: number;
    usageReadAt?: string | null;
    running: { site: string; project?: string; no?: string; task: string; startedAt?: string | null; duration?: string | null; percent?: number | null; datasets?: number }[];
    finishedTasks7d: number;
    loadedBundles: number;
    loadedPanos: number;
    aligned: number;
    instance?: { storage?: { used: string; total: string }; balance?: { used: number; total: number }; panoramas?: { used: number; total: number } } | null;
    days: { day: string; uploaded: number; processed: number }[];
  };
  teamJobs: { id: string; no: string; teamName: string; status: string; step?: string; updatedAt?: string; issues: number }[];
  post: { status: string; finishedAt?: string; error?: string } | null;
  activity: { id: string; at: string; seen?: string; kind: string; level: string; title: string; body?: string; href?: string }[];
};

const LEVEL: Record<string, string> = { info: "var(--accent)", success: "var(--green)", warning: "var(--amber)", error: "var(--red)" };
const STATUS_COLOR = (s: string) =>
  /production done/i.test(s) ? "var(--green)" : /in production/i.test(s) ? "var(--accent)" : /awaiting/i.test(s) ? "var(--amber)" : /hold|overdue|cancel/i.test(s) ? "var(--red)" : /deliver/i.test(s) ? "#7C8BA1" : "var(--faint)";

function ago(iso?: string | null) {
  if (!iso) return "never";
  const t = Date.parse(iso);
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 12) return `${h} h ago`;
  return new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function Panel({ title, sub, href, children, className = "" }: { title: string; sub?: string; href?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`dash-rise flex min-w-0 flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 md:p-6 ${className}`}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--text)]">{title}</h2>
          {sub && <p className="mt-0.5 text-xs text-[var(--faint)]">{sub}</p>}
        </div>
        {href && (
          <Link href={href} className="inline-flex shrink-0 items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--accent)]">
            Open <ArrowUpRight size={13} />
          </Link>
        )}
      </div>
      <div className="flex-1">{children}</div>
    </section>
  );
}

function Kpi({ label, value, of, hint, color, href, delay }: { label: string; value: number; of?: number; hint?: string; color: string; href: string; delay: number }) {
  return (
    <Link
      href={href}
      className="dash-rise group relative overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 transition-colors hover:border-[var(--border-strong)] md:p-5"
      style={{ animationDelay: `${delay}ms` }}
    >
      <span aria-hidden className="absolute inset-x-0 top-0 h-[2px]" style={{ backgroundColor: color }} />
      <p className="text-xs font-medium text-[var(--faint)]">{label}</p>
      <p className="mt-3 flex items-baseline gap-1.5">
        <CountUp value={value} className="text-3xl font-semibold leading-none text-[var(--text)]" />
        {of != null && <span className="num text-sm text-[var(--faint)]">/ {of.toLocaleString("en-US")}</span>}
      </p>
      {hint && <p className="mt-2 line-clamp-2 text-xs text-[var(--muted)] md:truncate">{hint}</p>}
      <ArrowUpRight size={14} className="absolute right-3 top-3 text-[var(--faint)] opacity-0 transition-opacity group-hover:opacity-100" />
    </Link>
  );
}

function Meter({ label, used, total, text }: { label: string; used: number; total: number; text: string }) {
  const pct = total ? Math.min(100, (used / total) * 100) : 0;
  const color = pct >= 95 ? "var(--red)" : pct >= 80 ? "var(--amber)" : "var(--green)";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-[var(--muted)]">{label}</span>
        <span className="num text-[var(--text)]">{text}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
        <div className="dash-grow h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
    </div>
  );
}

// A Time Tracking link with filters (?status=, ?team=, ?issues=, ?project=).
const tt = (q: Record<string, string>) => `/time-tracking?${new URLSearchParams(q).toString()}`;

const sizeOf = (s?: string) => {
  const m = (s || "").match(/([\d.,]+)\s*(KB|MB|GB|TB|PB)/i);
  return m ? Number(m[1].replace(/,/g, "")) * 1024 ** ({ KB: 1, MB: 2, GB: 3, TB: 4, PB: 5 } as Record<string, number>)[m[2].toUpperCase()] : 0;
};

export function Overview({ sum }: { sum: Summary | null }) {
  if (!sum)
    return (
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" aria-busy="true">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-[112px] animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
        ))}
      </div>
    );
  const { tijori: tj, teams, ivion: iv } = sum;
  const statusSlices: Slice[] = Object.entries(tj.byStatus)
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label, value, color: STATUS_COLOR(label), href: tt({ status: label }) }));
  const workingStatuses = Object.keys(tj.byStatus).filter((x) => /production|awaiting|hold|progress/i.test(x) && !/done/i.test(x));
  const teamSlices: Slice[] = [
    { label: "Team active", value: teams.active, color: "var(--green)", href: tt({ team: "active" }) },
    { label: "Team archived", value: teams.archived, color: "#7C8BA1", href: tt({ team: "archived" }) },
    { label: "Team not created yet", value: teams.none, color: "var(--amber)", href: tt({ team: "none" }) },
    ...(teams.unknown ? [{ label: "Not checked yet", value: teams.unknown, color: "var(--faint)" }] : []),
  ];
  const stages: Slice[] = iv
    ? [
        { label: "Uploading", value: iv.stage.uploading, color: "#C98A3A", href: "/ivion?filter=uploading" },
        { label: "Ready for processing", value: iv.stage.ready, color: "var(--red)", href: "/ivion?filter=ready" },
        { label: "Processing", value: iv.stage.processing, color: "var(--amber)", href: "/ivion?tab=processing" },
        { label: "Ready to download & align", value: iv.stage.processed, color: "var(--accent)", href: "/ivion?filter=processed" },
        { label: "Ready for alignment", value: iv.stage.dm || 0, color: "#8B7CF6", href: "/ivion?tab=dm" },
        { label: "In a bundle", value: iv.stage.added, color: "var(--green)", href: "/ivion?filter=bundled" },
      ]
    : [];
  const waiting = iv ? iv.stage.ready + iv.stage.uploading + iv.stage.processed + (iv.stage.dm || 0) : 0;
  const tr = tj.trackers;
  const attention = [
    ...teams.noTeamWorking.slice(0, 5).map((p) => ({ key: `t${p.no}`, no: p.no, text: p.name || "", tone: "amber" as const, pill: "No team", href: tt({ project: p.no }) })),
    ...sum.teamJobs
      .filter((j) => j.status !== "done" || j.issues)
      .slice(0, 4)
      .map((j) => ({
        key: `j${j.id}`,
        no: j.no,
        text: j.status === "failed" ? "Team creation stopped" : j.status === "done" ? `${j.issues} to check by hand` : "Creating team…",
        tone: (j.status === "failed" ? "red" : j.status === "done" ? "amber" : "blue") as "red" | "amber" | "blue",
        pill: j.status === "done" ? "Check" : j.status === "failed" ? "Stopped" : "Running",
        href: tt({ project: j.no }),
      })),
    ...(sum.post?.status === "failed" ? [{ key: "post", no: "", text: "Teams report could not be posted", tone: "red" as const, pill: "Failed", href: "/time-tracking" }] : []),
  ];

  return (
    <>
      <style>{`
        @keyframes dashRise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
        @keyframes dashGrow{from{transform:scaleX(0)}to{transform:scaleX(1)}}
        .dash-rise{animation:dashRise .55s cubic-bezier(.2,.8,.2,1) both}
        .dash-grow{transform-origin:left;animation:dashGrow 1s cubic-bezier(.2,.8,.2,1) both}
        @media (prefers-reduced-motion: reduce){.dash-rise,.dash-grow{animation:none}}
      `}</style>

      <p className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--faint)]">
        <span>Tijori read {ago(tj.updatedAt)}</span>
        <span>Time Trackers read {ago(tr.readAt)}</span>
        <span>Teams list read {ago(teams.readAt)}</span>
        {iv && <span>IVION read {ago(iv.readAt)}</span>}
      </p>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Projects in work" value={tj.working} of={tj.total} hint="Awaiting data, in production or on hold" color="var(--accent)" href={tt({ status: workingStatuses.join(",") })} delay={0} />
        <Kpi label="Projects without a team" value={teams.noTeamWorkingCount ?? teams.noTeamWorking.length} hint={`${teams.active} teams active in Teams`} color="var(--green)" href={tt({ team: "none" })} delay={60} />
        <Kpi label="Time Trackers with gaps" value={tr.withIssues} of={tr.evaluated} hint={`${tr.complete} complete · ${tr.hours.toLocaleString("en-US")} h logged`} color="var(--amber)" href={tt({ issues: "1" })} delay={120} />
        <Kpi label="IVION sites" value={iv?.sites || 0} hint={iv ? (iv.live != null && iv.usageReadAt ? `${iv.live} live · ${iv.unloaded} unloaded${iv.newToday ? ` · ${iv.newToday} new today` : ""}` : `${iv.published} published`) : "Not read yet"} color="#7C8BA1" href="/ivion" delay={180} />
        <Kpi label="Processing in IVION" value={iv?.running.length || 0} hint={iv ? `${iv.finishedTasks7d} tasks finished this week` : undefined} color="var(--amber)" href="/ivion?tab=processing" delay={240} />
        <Kpi label="Waiting in IVION" value={waiting} hint={iv ? `${iv.stage.ready} to process · ${iv.stage.processed} to download & align` : undefined} color="var(--red)" href="/ivion?filter=ready" delay={300} />
      </div>

      <BoardStrip />

      {iv && (
        <section className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Panel title="IVION pipeline" sub="Every dataset received, by where it is now. Click a stage to see its sites." href="/ivion">
            <StageBar stages={stages} />
            <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 xl:grid-cols-6">
              {stages.map((s) => (
                <li key={s.label}>
                  <Link href={s.href || "/ivion"} className="-m-1.5 block rounded-lg p-1.5 hover:bg-[var(--surface-2)]">
                    <p className="flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
                      <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: s.color }} />
                      {s.label}
                    </p>
                    <CountUp value={s.value} className="mt-1 block text-xl font-semibold" />
                  </Link>
                </li>
              ))}
            </ul>
            <Link href="/ivion" className="mt-5 grid gap-4 border-t border-[var(--border)] pt-4 hover:opacity-80 sm:grid-cols-3" aria-label="IVION instance health">
              {iv.instance?.panoramas && (
                <Meter label="Panoramas loaded" used={iv.instance.panoramas.used} total={iv.instance.panoramas.total} text={`${iv.instance.panoramas.used.toLocaleString("en-US")} of ${iv.instance.panoramas.total.toLocaleString("en-US")}`} />
              )}
              {iv.instance?.storage && <Meter label="Cloud storage" used={sizeOf(iv.instance.storage.used)} total={sizeOf(iv.instance.storage.total)} text={`${iv.instance.storage.used} of ${iv.instance.storage.total}`} />}
              {iv.instance?.balance && <Meter label="Processing balance used" used={iv.instance.balance.used} total={iv.instance.balance.total} text={`${Math.round((iv.instance.balance.used / iv.instance.balance.total) * 100)}%`} />}
            </Link>
            <p className="mt-4 text-xs text-[var(--muted)]">
              {iv.loadedBundles} bundles loaded ({iv.loadedPanos.toLocaleString("en-US")} panoramas) · {iv.aligned} sites aligned, ready for CERQA
            </p>
          </Panel>
          <Panel title="Last 14 days in IVION" sub="Datasets recorded and processed per day" href="/ivion?tab=processing">
            <DayBars days={iv.days} />
          </Panel>
        </section>
      )}

      <section className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Projects by Tijori status" sub={`${tj.total} projects; sub-projects count under their parent`} href="/projects">
          <Donut slices={statusSlices} unit="projects" />
        </Panel>
        <Panel title="Teams in Microsoft Teams" sub="Each project's own team (P-number)" href={tt({ team: "none" })}>
          <Donut slices={teamSlices} unit="projects" />
        </Panel>
      </section>

      <section className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title="Processing now" sub="IVION processing tasks running" href="/ivion?tab=processing">
          {!iv?.running.length ? (
            <p className="py-6 text-sm text-[var(--faint)]">Nothing is processing in IVION.</p>
          ) : (
            <ul className="space-y-3">
              {iv.running.slice(0, 6).map((r) => (
                <li key={r.site + r.task}>
                  <Link href={`/ivion?site=${encodeURIComponent(r.site)}`} className="-m-1.5 block rounded-lg p-1.5 hover:bg-[var(--surface-2)]">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate">
                      {r.no && <span className="num mr-1.5 text-[var(--accent)]">P{r.no}</span>}
                      {r.project || r.site}
                    </span>
                    <span className="num shrink-0 text-xs text-[var(--muted)]">{r.percent != null ? `${Math.round(r.percent)}%` : r.duration || "running"}</span>
                  </div>
                  <p className="truncate text-xs text-[var(--faint)]">
                    {r.task}
                    {r.datasets ? ` · ${r.datasets} datasets` : ""}
                  </p>
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[var(--surface-2)]">
                    {r.percent != null ? (
                      <div className="dash-grow h-full rounded-full bg-[var(--amber)]" style={{ width: `${r.percent}%` }} />
                    ) : (
                      <div className="h-full w-1/3 animate-pulse rounded-full bg-[var(--amber)]" />
                    )}
                  </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Needs attention" sub="Work without a team, and team requests" href={tt({ team: "none" })}>
          {!attention.length ? (
            <p className="py-6 text-sm text-[var(--faint)]">Nothing needs you right now.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {attention.map((x) => (
                <li key={x.key}>
                  <Link href={x.href} className="-mx-1.5 flex items-center justify-between gap-2 rounded-md px-1.5 py-0.5 hover:bg-[var(--surface-2)]">
                    <span className="min-w-0 truncate">
                      {x.no && <span className="num mr-1.5 text-[var(--faint)]">#{x.no}</span>}
                      {x.text}
                    </span>
                    <Pill tone={x.tone}>{x.pill}</Pill>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {tj.recentProjects.length > 0 && (
            <div className="mt-4 border-t border-[var(--border)] pt-3">
              <p className="mb-2 text-[11px] font-medium text-[var(--faint)]">New in Tijori (3 weeks)</p>
              <ul className="space-y-1.5 text-sm">
                {tj.recentProjects.map((p) => (
                  <li key={p.no}>
                    <Link href={`/project/${encodeURIComponent(p.no)}`} className="-mx-1.5 flex items-center justify-between gap-2 rounded-md px-1.5 py-0.5 hover:bg-[var(--surface-2)]">
                      <span className="min-w-0 truncate">
                        <span className="num mr-1.5 text-[var(--faint)]">#{p.no}</span>
                        {p.name}
                      </span>
                      <span className="shrink-0 text-xs text-[var(--muted)]">{p.status}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>

        <Panel title="Recent activity" sub="The latest notifications">
          {!sum.activity.length ? (
            <p className="py-6 text-sm text-[var(--faint)]">No activity yet. New IVION data, Tijori changes and finished processes show here.</p>
          ) : (
            <ol className="relative ml-1 space-y-3 border-l border-[var(--border)] pl-4">
              {sum.activity.slice(0, 8).map((a) => (
                <li key={a.id} className="relative">
                  <span className="absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--surface)]" style={{ backgroundColor: LEVEL[a.level] || "var(--faint)" }} />
                  {a.href ? (
                    <Link href={a.href} className="block text-sm leading-snug hover:text-[var(--accent)]">
                      {a.title}
                    </Link>
                  ) : (
                    <p className="text-sm leading-snug">{a.title}</p>
                  )}
                  <p className="text-[11px] text-[var(--faint)]">
                    {ago(a.at)}
                    {a.seen && Date.parse(a.seen) - Date.parse(a.at) > 3 * 3600000 ? ` · found ${ago(a.seen)}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </section>
    </>
  );
}
