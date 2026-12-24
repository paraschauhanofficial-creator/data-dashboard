"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { Check, ChevronDown, ChevronRight, Hand } from "lucide-react";
import { PageShell, Panel, PageLoading } from "@/components/ui/Page";
import SubTabs, { OVERSIGHT_TABS } from "@/components/ui/SubTabs";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { Chip, ChipRow, SearchBox, Select } from "@/components/ui/Controls";
import SortSelect from "@/components/ui/SortSelect";
import { sortProjects, dayMs, type ProjectSort } from "@/lib/sort-projects";
import { authFetch } from "@/lib/auth-fetch";
import { useSnapshot } from "@/lib/use-snapshot";
import { BOARD_STAGES, type BoardData, type BoardRow, type BoardStageKey, type Cell } from "@/lib/board-types";

// Oversight → Board: every project on the Production Tracker as a row of
// stages, Awaiting data → Delivered. Pick a project for what it is waiting
// for, its dates and its sub-projects. A stage can be set by hand.

type Show = "all" | "awaiting" | "production" | "done" | "delivered" | "due";
const LEGEND: Record<string, CSSProperties> = {
  done: { backgroundColor: "var(--green)" },
  partial: { background: "linear-gradient(90deg, var(--amber) 50%, color-mix(in srgb, var(--amber) 18%, var(--surface-2)) 50%)" },
  current: { backgroundColor: "var(--accent-soft)", boxShadow: "inset 0 0 0 2px var(--accent)" },
  todo: { backgroundColor: "var(--surface-2)" },
  na: { background: "repeating-linear-gradient(135deg, var(--surface-2) 0 4px, var(--surface) 4px 8px)" },
};

const fmt = (s?: string) => {
  if (!s) return "—";
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : s;
};
const dueText = (d: number | null) => (d == null ? "" : d < 0 ? `${-d}d overdue` : d === 0 ? "due today" : `${d}d left`);
const dueTone = (d: number | null) => (d == null ? "var(--faint)" : d < 0 ? "var(--red)" : d <= 7 ? "var(--amber)" : "var(--muted)");

export default function BoardPage() {
  const { data, loading, error, refresh } = useSnapshot<BoardData>("board", "/api/board");
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [client, setClient] = useState("");
  const [sort, setSort] = useState<ProjectSort>("attention");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ row: BoardRow; stage: BoardStageKey } | null>(null);

  const rows = useMemo(() => {
    if (!data) return [];
    const t = q.trim().toLowerCase();
    const fits = (r: BoardRow) => {
      if (client && r.client !== client) return false;
      const all = [r, ...r.subs];
      if (t && !all.some((x) => [x.no, `p${x.no}`, x.name, x.client].some((v) => v && v.toLowerCase().includes(t)))) return false;
      if (show === "awaiting") return all.some((x) => /await/i.test(x.status));
      if (show === "production") return all.some((x) => x.cells.production.state === "current");
      if (show === "done") return all.some((x) => x.cells.delivered.state === "current");
      if (show === "delivered") return r.cells.delivered.state === "done";
      if (show === "due") return r.daysLeft != null && r.daysLeft <= 7;
      return r.cells.delivered.state !== "done";
    };
    // Needs attention first: nearest (or overdue) delivery, then furthest behind.
    const base = data.rows.filter(fits).sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999) || a.at - b.at);
    return sortProjects(base, sort, (r) => r.no, (r) => dayMs(r.dates.added));
  }, [data, q, show, client, sort]);

  const count = (f: (r: BoardRow) => boolean) => (data ? data.rows.filter(f).length : 0);
  const sel = data?.rows.find((r) => r.no === picked) || data?.rows.flatMap((r) => r.subs).find((r) => r.no === picked) || null;
  const selMain = sel && sel.isSub ? data?.rows.find((r) => r.subs.some((s) => s.no === sel.no)) || null : null;

  async function setStage(no: string, stage: BoardStageKey, state: "done" | "na" | null) {
    setEditing(null);
    await authFetch("/api/board", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ no, stage, state }) });
    setTimeout(refresh, 5000);
  }

  if (loading && !data) return <PageLoading />;

  return (
    <PageShell title="Oversight" subtitle="Every project on the Production Tracker, from awaiting data to delivered. Pick a project to see what it is waiting for.">
      <SubTabs label="Oversight sections" tabs={OVERSIGHT_TABS} active="board" />
      {error && !data && <p className="text-sm text-[var(--red)]">{error}</p>}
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
              <Chip active={show === "delivered"} onClick={() => setShow("delivered")} count={count((r) => r.cells.delivered.state === "done")}>
                Delivered
              </Chip>
            </ChipRow>
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
            {/* The chart */}
            <Panel className="overflow-hidden">
              <div className="hidden grid-cols-[minmax(0,16rem)_minmax(0,1fr)_5.5rem] gap-3 border-b border-[var(--border)] px-4 py-2.5 text-[11px] text-[var(--faint)] md:grid">
                <span>Project</span>
                <span className="grid grid-cols-6 gap-[3px] px-[3px]">
                  {BOARD_STAGES.map((s) => (
                    <span key={s.key} className="text-center">
                      {s.label}
                    </span>
                  ))}
                </span>
                <span className="text-right">Delivery</span>
              </div>
              {rows.length === 0 && <p className="px-4 py-6 text-sm text-[var(--muted)]">No project matches.</p>}
              <ul className="divide-y divide-[var(--border)]">
                {rows.map((r) => (
                  <li key={r.no}>
                    <RowLine r={r} picked={picked === r.no} open={!!open[r.no]} onToggle={r.subs.length ? () => setOpen((o) => ({ ...o, [r.no]: !o[r.no] })) : undefined} onPick={() => setPicked(r.no)} onCell={(stage) => setEditing({ row: r, stage })} />
                    {open[r.no] && (
                      <ul className="border-t border-[var(--border)] bg-[var(--bg)]">
                        {r.subs.map((s) => (
                          <li key={s.no} className="border-b border-[var(--border)] last:border-b-0">
                            <RowLine r={s} picked={picked === s.no} onPick={() => setPicked(s.no)} onCell={(stage) => setEditing({ row: s, stage })} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[var(--border)] px-4 py-2.5 text-[11px] text-[var(--muted)]">
                {(["done", "partial", "current", "todo", "na"] as const).map((k) => (
                  <span key={k} className="inline-flex items-center gap-1.5">
                    <span className="h-[11px] w-[18px] rounded-[2px]" style={LEGEND[k]} />
                    {k === "done" ? "Done" : k === "partial" ? "Partly (fill shows how much)" : k === "current" ? "Now" : k === "todo" ? "Not yet" : "Not needed"}
                  </span>
                ))}
                <span className="inline-flex items-center gap-1.5">
                  <Hand size={11} /> Set by hand (click a block to change it)
                </span>
              </div>
            </Panel>

            {/* What the picked project is waiting for */}
            <div className="xl:sticky xl:top-20 xl:self-start">
              {sel ? <Notes r={sel} main={selMain} onPick={setPicked} /> : <Panel className="p-5 text-sm text-[var(--muted)]">Pick a project to see what it is waiting for, its dates and its sub-projects.</Panel>}
            </div>
          </div>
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

function cellText(c: Cell) {
  const s = c.state === "done" ? "Done" : c.state === "partial" ? "Partly done" : c.state === "current" ? "Now" : c.state === "na" ? "Not needed" : "Not yet";
  const m = c.manual ? ` · set by ${c.manual.by}, ${fmt(c.manual.at)}` : "";
  return `${s}${c.note ? `: ${c.note}` : ""}${m}`;
}

// One project: its name, then its six stages as a track.
function RowLine({ r, picked, open, onToggle, onPick, onCell }: { r: BoardRow; picked: boolean; open?: boolean; onToggle?: () => void; onPick: () => void; onCell: (s: BoardStageKey) => void }) {
  return (
    <div className={`grid gap-2 px-4 py-3 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_5.5rem] md:items-center md:gap-3 ${picked ? "bg-[var(--accent-soft)]" : ""}`}>
      <div className={`flex min-w-0 items-start gap-2 ${r.isSub ? "pl-6" : ""}`}>
        {onToggle ? (
          <button type="button" onClick={onToggle} aria-expanded={open} aria-label={open ? "Hide sub-projects" : "Show sub-projects"} className="mt-0.5 text-[var(--faint)] hover:text-[var(--text)]">
            {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </button>
        ) : (
          <span className="w-4" />
        )}
        <button type="button" onClick={onPick} className="min-w-0 text-left">
          <span className="flex items-baseline gap-2">
            <span className="num font-semibold text-[var(--accent)]">P{r.no}</span>
            <span className="truncate text-sm font-medium">{r.name}</span>
          </span>
          <span className="block truncate text-xs text-[var(--faint)]">
            {[r.client, r.status, r.subs.length ? `${r.subs.length} sub-projects` : ""].filter(Boolean).join(" · ")}
          </span>
          {r.newData && (
            <span className="mt-0.5 inline-block rounded bg-[var(--accent-soft)] px-1.5 py-px text-[11px] font-medium text-[var(--accent)]">
              New data: {r.newData.count} of {r.newData.total} datasets
            </span>
          )}
        </button>
      </div>
      <Track r={r} onCell={onCell} />
      <span className="num text-xs md:text-right" style={{ color: dueTone(r.daysLeft) }}>
        {dueText(r.daysLeft) || (r.dates.target ? fmt(r.dates.target) : "")}
      </span>
    </div>
  );
}

// Six stages as a strip of blocks: green done, amber filled as far as it is
// done, blue outline for where the project is now, striped when not needed.
function Track({ r, onCell }: { r: BoardRow; onCell: (s: BoardStageKey) => void }) {
  return (
    <div className="grid grid-cols-6 gap-[3px] rounded-[7px] bg-[var(--bg)] p-[3px]">
      {BOARD_STAGES.map((s, i) => {
        const c = r.cells[s.key];
        const pct = Math.round(Math.max(0.08, Math.min(0.95, c.part ?? 0.5)) * 100);
        const look: CSSProperties =
          c.state === "done"
            ? { backgroundColor: "var(--green)", color: "#0d2a19" }
            : c.state === "partial"
              ? { background: `linear-gradient(90deg, color-mix(in srgb, var(--amber) 85%, transparent) ${pct}%, color-mix(in srgb, var(--amber) 18%, var(--surface-2)) ${pct}%)`, color: "var(--text)", textShadow: "0 1px 2px rgba(0,0,0,.55)" }
              : c.state === "current"
                ? { backgroundColor: "var(--accent-soft)", color: "var(--accent)", boxShadow: "inset 0 0 0 2px var(--accent)" }
                : c.state === "na"
                  ? { background: "repeating-linear-gradient(135deg, var(--surface-2) 0 6px, var(--surface) 6px 12px)", color: "var(--faint)" }
                  : { backgroundColor: "var(--surface-2)", color: "var(--faint)" };
        const label = c.state === "done" ? "" : c.state === "current" ? "Now" : c.state === "partial" ? shortNote(c.note) : c.state === "na" ? "Not needed" : "";
        return (
          <button
            key={s.key}
            type="button"
            onClick={() => onCell(s.key)}
            title={`${s.label}: ${cellText(c)}`}
            aria-label={`${s.label}: ${cellText(c)}`}
            className={`relative flex h-[30px] min-w-0 items-center justify-center gap-1 px-1 text-[11.5px] font-semibold transition-[filter] hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)] ${
              i === 0 ? "rounded-l-[5px] rounded-r-[3px]" : i === 5 ? "rounded-l-[3px] rounded-r-[5px]" : "rounded-[3px]"
            }`}
            style={look}
          >
            {c.state === "done" && <Check size={14} strokeWidth={3} />}
            {label && <span className="hidden truncate md:inline">{label}</span>}
            {c.manual && <Hand size={10} className="absolute right-1 top-1 opacity-80" />}
          </button>
        );
      })}
    </div>
  );
}

// "3 of 5 processed" → "3 of 5"; "Done for the earlier data (8 of 10 datasets)" → "8 of 10".
function shortNote(note?: string) {
  const m = /(\d+)\s+of\s+(\d+)/.exec(note || "");
  return m ? `${m[1]} of ${m[2]}` : "Partly";
}

function Notes({ r, main, onPick }: { r: BoardRow; main: BoardRow | null; onPick: (no: string) => void }) {
  const stage = r.at >= BOARD_STAGES.length ? "Delivered" : BOARD_STAGES[r.at].label;
  return (
    <Panel className="p-4">
      {main && (
        <button type="button" onClick={() => onPick(main.no)} className="mb-2 text-xs text-[var(--accent)] hover:underline">
          ← P{main.no} {main.name}
        </button>
      )}
      <p className="num text-sm font-semibold text-[var(--accent)]">P{r.no}</p>
      <h2 className="text-base font-semibold">{r.name}</h2>
      <p className="text-xs text-[var(--muted)]">{[r.client, r.status].filter(Boolean).join(" · ")}</p>
      <p className="mt-2 text-sm">
        Now: <span className="font-medium">{stage}</span>
        {r.daysLeft != null && (
          <span className="ml-2" style={{ color: dueTone(r.daysLeft) }}>
            ({dueText(r.daysLeft)})
          </span>
        )}
      </p>

      <h3 className="mt-4 text-xs font-medium text-[var(--muted)]">Waiting for</h3>
      {r.waiting.length ? (
        <ul className="mt-1.5 space-y-1 text-sm">
          {r.waiting.map((w) => (
            <li key={w} className="flex gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: /overdue|failed/i.test(w) ? "var(--red)" : "var(--amber)" }} />
              {w}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-[var(--muted)]">Nothing is holding it.</p>
      )}

      <h3 className="mt-4 text-xs font-medium text-[var(--muted)]">Dates</h3>
      <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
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

      {(r.team.pm || r.team.arch || r.team.mep || r.team.qc) && (
        <>
          <h3 className="mt-4 text-xs font-medium text-[var(--muted)]">Team</h3>
          <dl className="mt-1.5 grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
            {(["pm", "arch", "mep", "qc"] as const).map((k) =>
              r.team[k] ? (
                <div key={k} className="contents">
                  <dt className="text-[var(--faint)]">{k === "pm" ? "PM" : k === "arch" ? "Arch" : k.toUpperCase()}</dt>
                  <dd className="truncate">{r.team[k]}</dd>
                </div>
              ) : null
            )}
          </dl>
        </>
      )}

      {r.subs.length > 0 && (
        <>
          <h3 className="mt-4 text-xs font-medium text-[var(--muted)]">Sub-projects</h3>
          <ul className="mt-1.5 space-y-2">
            {r.subs.map((s) => (
              <li key={s.no}>
                <button type="button" onClick={() => onPick(s.no)} className="w-full rounded-md p-1.5 text-left hover:bg-[var(--surface-2)]">
                  <span className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate">
                      <span className="num font-medium">P{s.no}</span> <span className="text-[var(--muted)]">{s.name}</span>
                    </span>
                    <span className="shrink-0 text-xs text-[var(--faint)]">{s.at >= BOARD_STAGES.length ? "Delivered" : BOARD_STAGES[s.at].label}</span>
                  </span>
                  <span className="mt-1 flex h-1.5 gap-0.5">
                    {BOARD_STAGES.map((st) => (
                      <span key={st.key} className="flex-1 rounded-full" style={{ backgroundColor: ["done", "na"].includes(s.cells[st.key].state) ? "var(--green)" : s.cells[st.key].state === "partial" ? "var(--amber)" : s.cells[st.key].state === "current" ? "var(--accent)" : "var(--surface-2)" }} />
                    ))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
