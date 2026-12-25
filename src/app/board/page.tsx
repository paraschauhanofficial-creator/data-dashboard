"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import ProjectFocus, { ProjectLinks, inProject, useProjectParam } from "@/components/ui/ProjectFocus";
import { ChevronDown, ChevronRight } from "lucide-react";
import { PageShell, Panel, PageLoading } from "@/components/ui/Page";
import SubTabs, { OVERSIGHT_TABS } from "@/components/ui/SubTabs";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { Chip, ChipRow, SearchBox, Select } from "@/components/ui/Controls";
import SortSelect from "@/components/ui/SortSelect";
import { sortProjects, dayMs, type ProjectSort } from "@/lib/sort-projects";
import { authFetch } from "@/lib/auth-fetch";
import { useSnapshot } from "@/lib/use-snapshot";
import { StageBlocks, SLIM_LEGEND, cellText } from "@/components/StageBlocks";
import { BOARD_STAGES, waitingLink, type BoardData, type BoardRow, type BoardStageKey } from "@/lib/board-types";

// Oversight → Board: every project on the Production Tracker as a row of
// stages, Awaiting data → Delivered. Pick a project for what it is waiting
// for, its dates and its sub-projects. A stage can be set by hand.

type Show = "all" | "awaiting" | "production" | "done" | "delivered" | "due" | "newdata" | `at-${BoardStageKey}`;
const SHOWS: string[] = ["all", "awaiting", "production", "done", "delivered", "due", "newdata", ...BOARD_STAGES.map((s) => `at-${s.key}`)];

const fmt = (s?: string) => {
  if (!s) return "—";
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : s;
};
const dueText = (d: number | null) => (d == null ? "" : d < 0 ? `${-d}d overdue` : d === 0 ? "due today" : `${d}d left`);
const dueTone = (d: number | null) => (d == null ? "var(--faint)" : d < 0 ? "var(--red)" : d <= 7 ? "var(--amber)" : "var(--muted)");

export default function BoardPage() {
  return (
    <Suspense>
      <Board />
    </Suspense>
  );
}

// ?project=804 opens that project (picked, its sub-projects open);
// ?show=due|awaiting|production|done|delivered|newdata picks a filter (Dashboard links).
function Board() {
  const { data, loading, error, refresh } = useSnapshot<BoardData>("board", "/api/board");
  const params = useSearchParams();
  const [project, clearProject] = useProjectParam();
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>(() => {
    const v = params.get("show") as Show;
    return v && SHOWS.includes(v) ? v : "all";
  });
  const [client, setClient] = useState("");
  const [sort, setSort] = useState<ProjectSort>("attention");
  const [open, setOpen] = useState<Record<string, boolean>>(() => (project ? { [project.split("-")[0]]: true } : {}));
  // The project whose notes are open under its row (one at a time).
  const [picked, setPicked] = useState<string | null>(() => project || null);
  const [editing, setEditing] = useState<{ row: BoardRow; stage: BoardStageKey } | null>(null);

  const rows = useMemo(() => {
    if (!data) return [];
    const t = q.trim().toLowerCase();
    const fits = (r: BoardRow) => {
      if (project) return inProject(project, r.no, r.subs.map((x) => x.no));
      if (client && r.client !== client) return false;
      const all = [r, ...r.subs];
      if (t && !all.some((x) => [x.no, `p${x.no}`, x.name, x.client].some((v) => v && v.toLowerCase().includes(t)))) return false;
      if (show === "awaiting") return all.some((x) => /await/i.test(x.status));
      if (show === "production") return all.some((x) => x.cells.production.state === "current");
      if (show === "done") return all.some((x) => x.cells.delivered.state === "current");
      if (show === "delivered") return r.cells.delivered.state === "done";
      if (show === "due") return r.daysLeft != null && r.daysLeft <= 7;
      if (show === "newdata") return !!r.newData;
      if (show.startsWith("at-")) {
        // Projects at that stage now (Dashboard "Where projects are").
        const i = BOARD_STAGES.findIndex((s) => `at-${s.key}` === show);
        return r.cells.delivered.state !== "done" && r.at === i;
      }
      return r.cells.delivered.state !== "done";
    };
    // Needs attention first: nearest (or overdue) delivery, then furthest behind.
    const base = data.rows.filter(fits).sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999) || a.at - b.at);
    return sortProjects(base, sort, (r) => r.no, (r) => dayMs(r.dates.added));
  }, [data, q, show, client, sort, project]);

  const count = (f: (r: BoardRow) => boolean) => (data ? data.rows.filter(f).length : 0);

  async function setStage(no: string, stage: BoardStageKey, state: "done" | "na" | null) {
    setEditing(null);
    await authFetch("/api/board", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ no, stage, state }) });
    setTimeout(refresh, 5000);
  }

  if (loading && !data) return <PageLoading />;

  return (
    <PageShell title="Oversight" subtitle="Every project on the Production Tracker, from awaiting data to delivered. Click a project for what it is waiting for, its dates and team.">
      <SubTabs label="Oversight sections" tabs={OVERSIGHT_TABS} active="board" />
      {error && !data && <p className="text-sm text-[var(--red)]">{error}</p>}
      <ProjectFocus no={project} onClear={clearProject} count={data ? rows.length : undefined} />
      {data && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <SearchBox value={q} onChange={setQ} placeholder="Project number, name, client" className="w-full sm:w-72" />
            <Select value={client} onChange={setClient} label="Client" className="w-full sm:w-56">
              <option value="">All clients</option>
              {data.clients.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            <SortSelect value={sort} onChange={setSort} />
          </div>
          <div className="mb-4">
            <ChipRow>
              {show.startsWith("at-") && (
                <Chip active onClick={() => setShow("all")}>
                  At {BOARD_STAGES.find((s) => `at-${s.key}` === show)?.label} ×
                </Chip>
              )}
              <Chip active={show === "all"} onClick={() => setShow("all")} count={count((r) => r.cells.delivered.state !== "done")}>
                Not delivered
              </Chip>
              <Chip active={show === "awaiting"} onClick={() => setShow("awaiting")} count={count((r) => [r, ...r.subs].some((x) => /await/i.test(x.status)))}>
                Awaiting data
              </Chip>
              <Chip active={show === "production"} onClick={() => setShow("production")} count={count((r) => [r, ...r.subs].some((x) => x.cells.production.state === "current"))}>
                In production
              </Chip>
              <Chip active={show === "done"} onClick={() => setShow("done")} count={count((r) => [r, ...r.subs].some((x) => x.cells.delivered.state === "current"))}>
                Ready to deliver
              </Chip>
              <Chip active={show === "due"} onClick={() => setShow("due")} count={count((r) => r.daysLeft != null && r.daysLeft <= 7)} tone="red">
                Due within 7 days
              </Chip>
              <Chip active={show === "newdata"} onClick={() => setShow("newdata")} count={count((r) => !!r.newData)}>
                New data
              </Chip>
              <Chip active={show === "delivered"} onClick={() => setShow("delivered")} count={count((r) => r.cells.delivered.state === "done")}>
                Delivered
              </Chip>
            </ChipRow>
          </div>

          {/* The chart: one slim row per project; its notes open under it */}
          <Panel className="overflow-hidden">
            <div className="hidden h-8 grid-cols-[minmax(0,2.4fr)_minmax(0,3fr)_6.5rem_1.25rem] items-center gap-4 border-b border-[var(--border)] px-3.5 text-[11px] text-[var(--faint)] md:grid">
              <span className="pl-6">Project</span>
              <span className="grid grid-cols-6 gap-[2px]">
                {BOARD_STAGES.map((s) => (
                  <span key={s.key} className="truncate text-center" title={s.label}>
                    <span className="xl:hidden">{s.short}</span>
                    <span className="hidden xl:inline">{s.label}</span>
                  </span>
                ))}
              </span>
              <span className="text-right">Delivery</span>
              <span />
            </div>
            {rows.length === 0 && <p className="px-4 py-6 text-sm text-[var(--muted)]">No project matches.</p>}
            <ul>
              {rows.map((r) => (
                <li key={r.no}>
                  <RowLine
                    r={r}
                    detail={picked === r.no}
                    onDetail={() => setPicked((p) => (p === r.no ? null : r.no))}
                    subsOpen={!!open[r.no]}
                    onSubs={r.subs.length ? () => setOpen((o) => ({ ...o, [r.no]: !o[r.no] })) : undefined}
                    onCell={(stage) => setEditing({ row: r, stage })}
                  />
                  {picked === r.no && <Notes r={r} />}
                  {open[r.no] &&
                    r.subs.map((s) => (
                      <div key={s.no}>
                        <RowLine r={s} detail={picked === s.no} onDetail={() => setPicked((p) => (p === s.no ? null : s.no))} onCell={(stage) => setEditing({ row: s, stage })} />
                        {picked === s.no && <Notes r={s} />}
                      </div>
                    ))}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-x-4 gap-y-1 px-3.5 py-2 text-[11px] text-[var(--faint)]">
              {(["done", "partial", "current", "todo", "na"] as const).map((k) => (
                <span key={k} className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-3.5 rounded-[2px]" style={SLIM_LEGEND[k]} />
                  {k === "done" ? "Done" : k === "partial" ? "Partly (fill shows how much)" : k === "current" ? "Now" : k === "todo" ? "Not yet" : "Not needed"}
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5">
                <span className="h-[5px] w-[5px] rounded-full bg-[var(--amber)]" /> Set by hand (click a block to change it)
              </span>
            </div>
          </Panel>
        </>
      )}

      {editing && (
        <Modal open onClose={() => setEditing(null)} title={`P${editing.row.no}: ${BOARD_STAGES.find((s) => s.key === editing.stage)!.label}`} subtitle={cellText(editing.row.cells[editing.stage])}>
          <div className="flex flex-col gap-2">
            <Button variant="primary" onClick={() => setStage(editing.row.no, editing.stage, "done")}>
              Mark done (and every stage before it)
            </Button>
            <Button onClick={() => setStage(editing.row.no, editing.stage, "na")}>Not needed for this project</Button>
            {editing.row.cells[editing.stage].manual && <Button onClick={() => setStage(editing.row.no, editing.stage, null)}>Back to automatic</Button>}
          </div>
        </Modal>
      )}
    </PageShell>
  );
}


// One project in one slim line: number, name, client and status, its six
// stages, the delivery date. Click it for its notes.
function RowLine({ r, detail, onDetail, subsOpen, onSubs, onCell }: { r: BoardRow; detail: boolean; onDetail: () => void; subsOpen?: boolean; onSubs?: () => void; onCell: (s: BoardStageKey) => void }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onDetail}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), onDetail())}
      aria-expanded={detail}
      className={`grid cursor-pointer grid-cols-[minmax(0,1fr)_38%] items-center gap-x-3 gap-y-1 border-b border-[var(--border)] px-3.5 py-2 hover:bg-white/[0.02] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)] md:h-10 md:grid-cols-[minmax(0,2.4fr)_minmax(0,3fr)_6.5rem_1.25rem] md:gap-4 md:py-0 ${detail ? "bg-white/[0.03]" : ""} ${r.isSub ? "bg-[var(--bg)]/60" : ""}`}
    >
      <span className={`flex min-w-0 items-baseline gap-2 ${r.isSub ? "pl-6" : ""}`}>
        {onSubs ? (
          <button
            type="button"
            onClick={(e) => (e.stopPropagation(), onSubs())}
            aria-expanded={subsOpen}
            aria-label={subsOpen ? "Hide sub-projects" : "Show sub-projects"}
            className="self-center text-[var(--faint)] hover:text-[var(--text)]"
          >
            {subsOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
        ) : (
          !r.isSub && <span className="w-[15px] shrink-0" />
        )}
        <span className={`num shrink-0 whitespace-nowrap text-[12.5px] font-semibold ${r.isSub ? "text-[var(--muted)]" : "text-[var(--accent)]"}`}>P{r.no}</span>
        <span className="truncate text-[13px] font-medium" title={r.name}>
          {r.name}
        </span>
        {r.newData && (
          <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-px text-[10.5px] text-[var(--accent)]" title={`${r.newData.count} of ${r.newData.total} datasets are new`}>
            New data
          </span>
        )}
        <span className="hidden min-w-0 flex-1 truncate text-[11.5px] text-[var(--faint)] lg:inline">
          {[r.client, r.status, r.subs.length ? `${r.subs.length} sub-projects` : ""].filter(Boolean).join(" · ")}
        </span>
      </span>
      <StageBlocks cells={r.cells} onCell={onCell} slim />
      <span className="num col-span-2 text-[11.5px] md:col-span-1 md:text-right" style={{ color: dueTone(r.daysLeft) }}>
        {dueText(r.daysLeft) || (r.dates.target ? fmt(r.dates.target) : "")}
      </span>
      <span className="hidden justify-end text-[var(--faint)] md:flex">{detail ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
    </div>
  );
}

// A project's notes, opened under its row: what it is waiting for (each with
// where it gets fixed), its dates and its team.
function Notes({ r }: { r: BoardRow }) {
  const stage = r.at >= BOARD_STAGES.length ? "Delivered" : BOARD_STAGES[r.at].label;
  return (
    <div className={`grid gap-6 border-b border-[var(--border)] bg-[var(--bg)] px-3.5 py-4 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.9fr)] ${r.isSub ? "md:pl-[4.5rem]" : "md:pl-12"}`}>
      <div className="min-w-0">
        <p className="text-sm">
          Now: <span className="font-medium">{stage}</span>
          {r.daysLeft != null && (
            <span className="ml-2" style={{ color: dueTone(r.daysLeft) }}>
              ({dueText(r.daysLeft)})
            </span>
          )}
        </p>
        {r.newData && (
          <p className="mt-1 text-xs text-[var(--accent)]">
            New data: {r.newData.count} of {r.newData.total} datasets; back at {BOARD_STAGES.find((x) => x.key === r.newData!.at)?.label}.
          </p>
        )}
        <h3 className="mt-3 text-[11.5px] font-medium text-[var(--muted)]">Waiting for</h3>
        {r.waiting.length ? (
          <ul className="mt-1.5 space-y-1 text-[13px]">
            {r.waiting.map((w) => {
              const go = waitingLink(r.no, w);
              return (
                <li key={w} className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: /overdue|failed|archived/i.test(w) ? "var(--red)" : "var(--amber)" }} />
                  <span className="min-w-0">
                    {w}
                    {go && (
                      <Link href={go.href} className="ml-1.5 whitespace-nowrap text-xs text-[var(--accent)] hover:underline">
                        {go.label} →
                      </Link>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-1 text-[13px] text-[var(--muted)]">Nothing is holding it.</p>
        )}
        <ProjectLinks no={r.no} here="board" className="mt-3" />
      </div>

      <div className="min-w-0">
        <h3 className="text-[11.5px] font-medium text-[var(--muted)]">Dates</h3>
        <dl className="mt-1.5 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
          <dt className="text-[var(--faint)]">Added</dt>
          <dd className="num">{fmt(r.dates.added)}</dd>
          <dt className="text-[var(--faint)]">Planned</dt>
          <dd className="num">{fmt(r.dates.planned)}</dd>
          <dt className="text-[var(--faint)]">Target</dt>
          <dd className="num" style={{ color: dueTone(r.daysLeft) }}>
            {fmt(r.dates.target)}
          </dd>
          <dt className="text-[var(--faint)]">Last production</dt>
          <dd className="num">{fmt(r.dates.lastProduction)}</dd>
          <dt className="text-[var(--faint)]">Last delivered</dt>
          <dd className="num">{fmt(r.dates.lastDelivered)}</dd>
        </dl>
      </div>

      <div className="min-w-0">
        <h3 className="text-[11.5px] font-medium text-[var(--muted)]">Team</h3>
        {r.team.pm || r.team.arch || r.team.mep || r.team.qc ? (
          <dl className="mt-1.5 grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
            {(["pm", "arch", "mep", "qc"] as const).map((k) =>
              r.team[k] ? (
                <div key={k} className="contents">
                  <dt className="text-[var(--faint)]">{k === "pm" ? "PM" : k === "arch" ? "Arch" : k.toUpperCase()}</dt>
                  <dd className="truncate">{r.team[k]}</dd>
                </div>
              ) : null
            )}
          </dl>
        ) : (
          <p className="mt-1 text-[13px] text-[var(--muted)]">Not on the Production Tracker.</p>
        )}
      </div>
    </div>
  );
}
