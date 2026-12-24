"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { getSnapshot, useSnapshotUpdates } from "@/lib/use-snapshot";
import SortSelect from "@/components/ui/SortSelect";
import { compareNo, dayMs, sortProjects, type ProjectSort } from "@/lib/sort-projects";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Check as CheckIcon, ChevronDown, ChevronRight, MessageSquare, Plus, Repeat as RepeatIcon, Send, Trash2, X } from "lucide-react";
import { PageShell, Panel, EmptyState } from "@/components/ui/Page";
import SubTabs from "@/components/ui/SubTabs";
import Button from "@/components/ui/Button";
import Pill from "@/components/ui/Pill";
import { inputClass } from "@/components/ui/Controls";
import { authFetch } from "@/lib/auth-fetch";
import {
  CHECKS,
  type Check,
  type CheckKey,
  type DeliveryTodo,
  type IvionTodo,
  type ProjectTodo,
  type Repeat,
  type TaskTodo,
  type TodoData,
} from "@/lib/todo-types";

type TabId = "list" | "checks" | "deliveries" | "ivion" | "tasks";

// ---------- small helpers ----------

const fmtDay = (iso: string) =>
  new Date(iso + (iso.length === 10 ? "T00:00:00" : "")).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const firstName = (s?: string) => (s || "").split(/[ @.]/)[0] || s || "";
const dueText = (d: number) => (d < 0 ? `${-d} day${d === -1 ? "" : "s"} overdue` : d === 0 ? "Today" : d === 1 ? "Tomorrow" : `In ${d} days`);
const REPEAT: Record<Repeat, string> = { none: "Once", daily: "Every day", weekdays: "Every weekday", weekly: "Every week" };

// A round tick box. Ticked items are struck through by the row, not here.
function Tick({ on, onChange, label, tone = "green" }: { on: boolean; onChange: () => void; label: string; tone?: "green" | "blue" }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      onClick={onChange}
      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
        on
          ? tone === "green"
            ? "border-[var(--green)] bg-[var(--green)] text-[#0B1017]"
            : "border-[var(--accent)] bg-[var(--accent)] text-[#0B1017]"
          : "border-[var(--border-strong)] hover:border-[var(--muted)]"
      }`}
    >
      {on && <CheckIcon size={13} strokeWidth={3} />}
    </button>
  );
}

function SectionHead({ title, count, href, onAll }: { title: string; count: number; href?: string; onAll?: () => void }) {
  return (
    <div className="flex items-center justify-between px-4 pb-1 pt-4">
      <h3 className="text-xs font-semibold text-[var(--faint)]">
        {title} <span className="num ml-1 text-[var(--muted)]">{count}</span>
      </h3>
      {onAll && count > 0 && (
        <button onClick={onAll} className="text-xs text-[var(--muted)] hover:text-[var(--text)]">
          See all
        </button>
      )}
      {href && (
        <Link href={href} className="text-xs text-[var(--muted)] hover:text-[var(--text)]">
          Open
        </Link>
      )}
    </div>
  );
}

// The 4 checks of a project as small dots: green done, hollow open.
function CheckDots({ p }: { p: ProjectTodo }) {
  return (
    <span className="inline-flex items-center gap-1" aria-label={`${CHECKS.filter((c) => p.checks[c.key].state === "done").length} of 4 checks done`}>
      {CHECKS.map((c) => (
        <span
          key={c.key}
          title={`${c.label}: ${p.checks[c.key].state === "done" ? "done" : p.checks[c.key].why}`}
          className={`h-2 w-2 rounded-full ${p.checks[c.key].state === "done" ? "bg-[var(--green)]" : "border border-[var(--border-strong)]"}`}
        />
      ))}
    </span>
  );
}

// ---------- the page ----------

function TodoInner() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = (params.get("tab") as TabId) || "list";
  const [data, setData] = useState<TodoData | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const d = await getSnapshot<TodoData>("todo", "/api/todo");
      if (!d) return;
      setData(d);
      setError("");
    } catch {
      setError("Could not load the to-do list");
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);
  // Reloaded when its saved result is updated (no timers).
  useSnapshotUpdates(["todo"], load);

  // Every change is sent to the server and shown at once.
  const act = useCallback(
    async (body: Record<string, unknown>, optimistic: (d: TodoData) => TodoData) => {
      setData((d) => (d ? optimistic(structuredClone(d)) : d));
      const res = await authFetch("/api/todo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res || !res.ok) {
        const j = res ? await res.json().catch(() => ({})) : {};
        setError(j.error || "Could not save that change");
      }
      void load();
    },
    [load]
  );

  const pick = (id: string) => router.replace(id === "list" ? "/todo" : `/todo?tab=${id}`, { scroll: false });

  const counts = useMemo(() => {
    if (!data) return null;
    return {
      checks: data.projects.filter((p) => !p.done).length,
      deliveries: data.deliveries.filter((d) => d.daysLeft <= 0 && !d.delivered).length,
      ivion: data.ivion.filter((i) => !i.seen).length,
      tasks: data.tasks.filter((t) => !t.done).length,
    };
  }, [data]);

  const tabs = [
    { id: "board", label: "Board", href: "/board" },
    { id: "list", label: "List" },
    { id: "pipeline", label: "Pipeline", href: "/pipeline" },
    { id: "checks", label: "Project checks", count: counts?.checks ?? null },
    { id: "deliveries", label: "Deliveries", count: counts?.deliveries ?? null, dot: counts && counts.deliveries ? ("red" as const) : undefined },
    { id: "ivion", label: "IVION updates", count: counts?.ivion ?? null, dot: counts && counts.ivion ? ("blue" as const) : undefined },
    { id: "tasks", label: "Tasks", count: counts?.tasks ?? null },
  ];

  return (
    <PageShell
      title="To-do"
      subtitle="Everything that needs doing, for the whole team: project checks, deliveries, new IVION data and regular tasks. Ticks are shared, with who ticked and when."
    >
      <SubTabs label="Oversight sections" tabs={tabs} active={tab} onPick={pick} />
      {error && (
        <div className="mb-4 rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-3 py-2 text-sm text-[var(--red)]">{error}</div>
      )}
      {!data ? (
        <p className="text-sm text-[var(--muted)]">Loading…</p>
      ) : tab === "checks" ? (
        <ChecksTab data={data} act={act} />
      ) : tab === "deliveries" ? (
        <DeliveriesTab data={data} act={act} />
      ) : tab === "ivion" ? (
        <IvionTab data={data} act={act} />
      ) : tab === "tasks" ? (
        <TasksTab data={data} act={act} />
      ) : (
        <ListTab data={data} act={act} pick={pick} />
      )}
    </PageShell>
  );
}

type Act = (body: Record<string, unknown>, optimistic: (d: TodoData) => TodoData) => Promise<void>;
const ME = "you";
const nowIso = () => new Date().toISOString();

// Optimistic changes, mirrored by the server.
const tickCheck = (no: string, key: CheckKey, done: boolean) => (d: TodoData) => {
  const p = d.projects.find((x) => x.no === no);
  if (p) {
    p.checks[key] = done ? { state: "done", auto: false, why: "Ticked by hand", by: ME, at: nowIso() } : { state: "open", auto: false, why: "Not ticked yet" };
    p.done = CHECKS.every((c) => p.checks[c.key].state === "done");
  }
  return d;
};
const tickDelivery = (no: string, done: boolean) => (d: TodoData) => {
  const x = d.deliveries.find((y) => y.no === no);
  if (x) x.delivered = done ? { by: ME, at: nowIso() } : undefined;
  return d;
};
const tickIvion = (id: string, done: boolean) => (d: TodoData) => {
  const x = d.ivion.find((y) => y.id === id);
  if (x) x.seen = done ? { by: ME, at: nowIso() } : undefined;
  return d;
};
const tickTask = (id: string, done: boolean) => (d: TodoData) => {
  const x = d.tasks.find((y) => y.id === id);
  if (x) x.done = done ? { by: ME, at: nowIso() } : undefined;
  return d;
};

// ---------- List: everything open, in one place ----------

function ListTab({ data, act, pick }: { data: TodoData; act: Act; pick: (id: string) => void }) {
  const urgent = data.deliveries.filter((d) => d.daysLeft <= 0);
  const week = data.deliveries.filter((d) => d.daysLeft > 0);
  const ivion = data.ivion.filter((i) => !i.seen).slice(0, 5);
  const open = data.projects.filter((p) => !p.done);
  const tasks = data.tasks.filter((t) => !t.done || isToday(t.done.at));
  const doneProjects = data.projects.filter((p) => p.done).length;

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <Panel className="overflow-hidden pb-2">
        <SectionHead title="Deliveries due" count={urgent.filter((d) => !d.delivered).length} onAll={() => pick("deliveries")} />
        {urgent.length === 0 ? (
          <p className="px-4 pb-2 text-sm text-[var(--muted)]">Nothing due today.</p>
        ) : (
          urgent.map((d) => (
            <Row key={d.no} done={!!d.delivered}>
              <Tick on={!!d.delivered} label={`Delivered ${d.no}`} onChange={() => act({ action: "delivered", no: d.no, done: !d.delivered }, tickDelivery(d.no, !d.delivered))} />
              <div className="min-w-0 flex-1">
                <Title done={!!d.delivered}>
                  <span className="num text-[var(--muted)]">{d.no}</span> {d.name}
                </Title>
                <Meta>
                  <span className={d.daysLeft < 0 ? "text-[var(--red)]" : "text-[var(--amber)]"}>{dueText(d.daysLeft)}</span> · {d.client} · {d.ready} of 4 checks
                </Meta>
              </div>
            </Row>
          ))
        )}

        <SectionHead title="New in IVION" count={data.ivion.filter((i) => !i.seen).length} onAll={() => pick("ivion")} />
        {ivion.length === 0 ? (
          <p className="px-4 pb-2 text-sm text-[var(--muted)]">Nothing new.</p>
        ) : (
          ivion.map((i) => (
            <Row key={i.id}>
              <Tick on={!!i.seen} label={`Handled: ${i.text}`} tone="blue" onChange={() => act({ action: "seen", id: i.id, done: !i.seen }, tickIvion(i.id, !i.seen))} />
              <div className="min-w-0 flex-1">
                <Title>
                  {i.text} <span className="text-[var(--muted)]">on {i.site}</span>
                </Title>
                <Meta>
                  {i.project ? `${i.project} · ` : ""}
                  {fmtWhen(i.at)}
                </Meta>
              </div>
            </Row>
          ))
        )}

        <SectionHead title="Project checks open" count={open.length} onAll={() => pick("checks")} />
        {open.slice(0, 6).map((p) => {
          const next = CHECKS.find((c) => p.checks[c.key].state === "open")!;
          return (
            <Row key={p.no}>
              <span className="mt-1.5">
                <CheckDots p={p} />
              </span>
              <div className="min-w-0 flex-1">
                <Title>
                  <span className="num text-[var(--muted)]">{p.no}</span> {p.name}
                </Title>
                <Meta>
                  <span className="text-[var(--amber)]">{next.label}:</span> {p.checks[next.key].why}
                </Meta>
              </div>
              {next.key === "revit" && (
                <Button className="h-8 px-3 text-xs" onClick={() => act({ action: "check", no: p.no, key: "revit", done: true }, tickCheck(p.no, "revit", true))}>
                  Revit aligned
                </Button>
              )}
            </Row>
          );
        })}
        {open.length > 6 && (
          <button onClick={() => pick("checks")} className="px-4 py-2 text-sm text-[var(--muted)] hover:text-[var(--text)]">
            {open.length - 6} more projects with open checks
          </button>
        )}

        <SectionHead title="Tasks" count={data.tasks.filter((t) => !t.done).length} onAll={() => pick("tasks")} />
        {tasks.length === 0 ? (
          <p className="px-4 pb-2 text-sm text-[var(--muted)]">No tasks. Add one on the right.</p>
        ) : (
          <div className="space-y-2 px-4 pb-2 pt-1">
            {tasks.map((t) => (
              <TaskRow key={t.id} t={t} act={act} />
            ))}
          </div>
        )}
      </Panel>

      <div className="space-y-5">
        <Panel className="p-4">
          <h3 className="text-xs font-semibold text-[var(--faint)]">Project checks</h3>
          <p className="mt-2 text-2xl font-semibold">
            <span className="num">{doneProjects}</span>
            <span className="text-base font-normal text-[var(--muted)]"> of {data.projects.length} fully checked</span>
          </p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
            <div className="h-full rounded-full bg-[var(--green)]" style={{ width: `${data.projects.length ? (doneProjects / data.projects.length) * 100 : 0}%` }} />
          </div>
          <ul className="mt-4 space-y-1.5 text-sm">
            {CHECKS.map((c) => {
              const n = data.projects.filter((p) => p.checks[c.key].state === "open").length;
              return (
                <li key={c.key} className="flex justify-between">
                  <span className="text-[var(--muted)]">{c.label}</span>
                  <span className={`num ${n ? "text-[var(--amber)]" : "text-[var(--green)]"}`}>{n ? `${n} open` : "all done"}</span>
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel className="overflow-hidden">
          <SectionHead title="Next 7 days" count={week.length} onAll={() => pick("deliveries")} />
          {week.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-[var(--muted)]">No deliveries this week.</p>
          ) : (
            <ul className="pb-2">
              {week.slice(0, 6).map((d) => (
                <li key={d.no} className="flex items-center gap-3 px-4 py-2">
                  <DateBadge iso={d.target} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">
                      <span className="num text-[var(--muted)]">{d.no}</span> {d.name}
                    </div>
                    <div className="text-xs text-[var(--faint)]">
                      {dueText(d.daysLeft)} · {d.ready} of 4 checks
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel className="p-4">
          <h3 className="mb-3 text-xs font-semibold text-[var(--faint)]">Add a task</h3>
          <AddTask act={act} compact />
        </Panel>
      </div>
    </div>
  );
}

const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

function Row({ children, done }: { children: React.ReactNode; done?: boolean }) {
  return <div className={`flex items-start gap-3 px-4 py-2.5 ${done ? "opacity-60" : ""}`}>{children}</div>;
}
function Title({ children, done }: { children: React.ReactNode; done?: boolean }) {
  return <div className={`text-sm [overflow-wrap:anywhere] ${done ? "text-[var(--muted)] line-through" : ""}`}>{children}</div>;
}
function Meta({ children }: { children: React.ReactNode }) {
  return <div className="mt-0.5 text-xs text-[var(--faint)] [overflow-wrap:anywhere]">{children}</div>;
}
function DateBadge({ iso, tone }: { iso: string; tone?: "red" | "amber" }) {
  const d = new Date(iso + "T00:00:00");
  return (
    <div
      className={`flex w-11 shrink-0 flex-col items-center rounded-lg border py-1 leading-none ${
        tone === "red" ? "border-[var(--red)]/50 text-[var(--red)]" : tone === "amber" ? "border-[var(--amber)]/50 text-[var(--amber)]" : "border-[var(--border)]"
      }`}
    >
      <span className="num text-base font-semibold">{d.getDate()}</span>
      <span className="mt-0.5 text-[10px] text-[var(--faint)]">{d.toLocaleDateString("en-GB", { month: "short" })}</span>
    </div>
  );
}

// ---------- Project checks ----------

function ChecksTab({ data, act }: { data: TodoData; act: Act }) {
  // ?project=804 (from the project page): search for it, done ones shown too.
  const asked = useSearchParams().get("project") || "";
  const [show, setShow] = useState<"open" | "all">(asked ? "all" : "open");
  const [q, setQ] = useState(asked);
  const [doneOpen, setDoneOpen] = useState(!!asked);
  const [sort, setSort] = useState<ProjectSort>("attention");

  const match = (p: ProjectTodo) => !q || `${p.no} ${p.name} ${p.client || ""}`.toLowerCase().includes(q.toLowerCase());
  // Main projects with their sub-projects under them.
  const groups = useMemo(() => {
    const mains = data.projects.filter((p) => !p.parent);
    const subsOf = (no: string) => data.projects.filter((p) => p.parent === no);
    const orphans = data.projects.filter((p) => p.parent && !mains.some((m) => m.no === p.parent));
    return [...mains.map((m) => ({ main: m as ProjectTodo | null, subs: subsOf(m.no), key: m.no })), ...orphans.map((o) => ({ main: null, subs: [o], key: o.no }))];
  }, [data.projects]);

  // Tijori gives the To-do no "added" date, so the third choice is the latest target date.
  const visible = sortProjects(
    groups
      .map((g) => ({ ...g, subs: g.subs.filter(match), mainOk: g.main ? match(g.main) || g.subs.some(match) : false }))
      .filter((g) => g.mainOk || g.subs.length),
    sort,
    (g) => g.key,
    (g) => Math.max(0, ...[g.main, ...g.subs].map((p) => dayMs(p?.target)))
  ).map((g) => (sort === "numDesc" ? { ...g, subs: [...g.subs].sort((a, b) => compareNo(b.no, a.no)) } : g));
  const isDone = (g: (typeof visible)[number]) => (!g.main || g.main.done) && g.subs.every((s) => s.done);
  const openGroups = visible.filter((g) => !isDone(g));
  const doneGroups = visible.filter(isDone);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border border-[var(--border)] p-0.5 text-sm">
          {(["open", "all"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setShow(v)}
              className={`rounded-md px-3 py-1.5 ${show === v ? "bg-[var(--surface-2)] text-[var(--text)]" : "text-[var(--muted)]"}`}
            >
              {v === "open" ? "Open checks" : "All projects"}
            </button>
          ))}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a project" className={`${inputClass} max-w-xs`} aria-label="Find a project" />
        <SortSelect value={sort} onChange={setSort} newestLabel="Latest target date" />
        <p className="text-xs text-[var(--faint)]">Green ticks come from Tijori, IVION and Teams by themselves. Any check can also be ticked by hand.</p>
      </div>

      <Panel className="overflow-hidden">
        <div className="hidden grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))] gap-3 border-b border-[var(--border)] px-4 py-2.5 text-xs font-medium text-[var(--faint)] lg:grid">
          <div>Project</div>
          {CHECKS.map((c) => (
            <div key={c.key} title={c.how}>
              {c.label}
            </div>
          ))}
        </div>
        {(show === "open" ? openGroups : visible).map((g) => (
          <div key={g.key} className="border-b border-[var(--border)] last:border-b-0">
            {g.main && <ProjectRow p={g.main} act={act} />}
            {g.subs.map((s) => (
              <ProjectRow key={s.no} p={s} act={act} sub />
            ))}
          </div>
        ))}
        {show === "open" && openGroups.length === 0 && <EmptyState title="Every project is fully checked" />}
      </Panel>

      {show === "open" && doneGroups.length > 0 && (
        <div className="mt-4">
          <button onClick={() => setDoneOpen((v) => !v)} className="flex items-center gap-1.5 text-sm text-[var(--muted)] hover:text-[var(--text)]">
            {doneOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />} Fully checked ({doneGroups.reduce((n, g) => n + (g.main ? 1 : 0) + g.subs.length, 0)})
          </button>
          {doneOpen && (
            <Panel className="mt-2 overflow-hidden">
              {doneGroups.map((g) => (
                <div key={g.key} className="border-b border-[var(--border)] last:border-b-0">
                  {g.main && <ProjectRow p={g.main} act={act} />}
                  {g.subs.map((s) => (
                    <ProjectRow key={s.no} p={s} act={act} sub />
                  ))}
                </div>
              ))}
            </Panel>
          )}
        </div>
      )}
    </>
  );
}

function ProjectRow({ p, act, sub }: { p: ProjectTodo; act: Act; sub?: boolean }) {
  return (
    <div className={`grid gap-3 px-4 py-3 lg:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))] ${p.done ? "opacity-60" : ""}`}>
      <div className={`min-w-0 ${sub ? "border-l-2 border-[var(--border-strong)] pl-3" : ""}`}>
        <div className={`text-sm font-medium [overflow-wrap:anywhere] ${p.done ? "text-[var(--muted)] line-through" : ""}`}>
          <span className="num text-[var(--muted)]">{p.no}</span> {p.name}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[var(--faint)]">
          {p.client && <span>{p.client}</span>}
          {p.status && <span>· {p.status}</span>}
          {p.target && <span>· due {fmtDay(p.target)}</span>}
        </div>
      </div>
      {CHECKS.map((c) => (
        <CheckCell key={c.key} c={p.checks[c.key]} label={c.label} onToggle={() => act({ action: "check", no: p.no, key: c.key, done: p.checks[c.key].state !== "done" }, tickCheck(p.no, c.key, p.checks[c.key].state !== "done"))} />
      ))}
    </div>
  );
}

function CheckCell({ c, label, onToggle }: { c: Check; label: string; onToggle: () => void }) {
  const done = c.state === "done";
  return (
    <div className="flex items-start gap-2">
      <Tick on={done} label={`${label}${done ? " (done)" : ""}`} onChange={() => (!done || !c.auto ? onToggle() : undefined)} />
      <div className="min-w-0">
        <div className="text-xs lg:hidden">{label}</div>
        <div className={`text-xs [overflow-wrap:anywhere] ${done ? "text-[var(--muted)]" : "text-[var(--amber)]"}`}>
          {done ? (c.auto ? c.why : `By ${firstName(c.by)}${c.at ? `, ${fmtWhen(c.at)}` : ""}`) : c.why}
        </div>
      </div>
    </div>
  );
}

// ---------- Deliveries ----------

function DeliveriesTab({ data, act }: { data: TodoData; act: Act }) {
  const groups: { title: string; tone?: "red" | "amber"; items: DeliveryTodo[] }[] = [
    { title: "Overdue", tone: "red", items: data.deliveries.filter((d) => d.daysLeft < 0) },
    { title: "Today", tone: "amber", items: data.deliveries.filter((d) => d.daysLeft === 0) },
    { title: "Next 7 days", items: data.deliveries.filter((d) => d.daysLeft > 0) },
  ];
  if (!data.deliveries.length) return <EmptyState title="No deliveries due in the next 7 days">Target dates come from Tijori&apos;s Production Tracker.</EmptyState>;
  return (
    <div className="space-y-5">
      {groups.map(
        (g) =>
          g.items.length > 0 && (
            <section key={g.title}>
              <h2 className={`mb-2 text-sm font-semibold ${g.tone === "red" ? "text-[var(--red)]" : g.tone === "amber" ? "text-[var(--amber)]" : ""}`}>
                {g.title} <span className="num font-normal text-[var(--muted)]">{g.items.length}</span>
              </h2>
              <Panel className="overflow-hidden">
                {g.items.map((d) => (
                  <div key={d.no} className={`flex flex-wrap items-center gap-4 border-b border-[var(--border)] px-4 py-3 last:border-b-0 ${d.delivered ? "opacity-60" : ""}`}>
                    <DateBadge iso={d.target} tone={g.tone} />
                    <div className="min-w-0 flex-1">
                      <div className={`text-sm font-medium [overflow-wrap:anywhere] ${d.delivered ? "text-[var(--muted)] line-through" : ""}`}>
                        <span className="num text-[var(--muted)]">{d.no}</span> {d.name}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--faint)]">
                        {d.client} · {dueText(d.daysLeft)}
                        {d.pm ? ` · PM ${d.pm}` : ""}
                      </div>
                    </div>
                    {d.status && <Pill tone={/hold|issue/i.test(d.status) ? "red" : /qc|review/i.test(d.status) ? "amber" : "blue"}>{d.status}</Pill>}
                    <div className="w-28 text-xs text-[var(--muted)]">
                      <div className="mb-1">{d.ready} of 4 checks</div>
                      <div className="h-1 overflow-hidden rounded-full bg-[var(--surface-2)]">
                        <div className="h-full rounded-full bg-[var(--green)]" style={{ width: `${(d.ready / 4) * 100}%` }} />
                      </div>
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--muted)]">
                      <Tick on={!!d.delivered} label={`Delivered ${d.no}`} onChange={() => act({ action: "delivered", no: d.no, done: !d.delivered }, tickDelivery(d.no, !d.delivered))} />
                      {d.delivered ? `Delivered (${firstName(d.delivered.by)})` : "Delivered"}
                    </label>
                  </div>
                ))}
              </Panel>
            </section>
          )
      )}
    </div>
  );
}

// ---------- IVION updates ----------

function IvionTab({ data, act }: { data: TodoData; act: Act }) {
  const byDay = useMemo(() => {
    const m = new Map<string, IvionTodo[]>();
    for (const i of data.ivion) {
      const k = new Date(i.at).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long" });
      m.set(k, [...(m.get(k) || []), i]);
    }
    return [...m.entries()];
  }, [data.ivion]);
  if (!data.ivion.length) return <EmptyState title="Nothing new in IVION">New uploads and processed datasets appear here after each IVION read.</EmptyState>;
  return (
    <div className="space-y-5">
      {byDay.map(([day, items]) => (
        <section key={day}>
          <h2 className="mb-2 text-sm font-semibold">{day}</h2>
          <Panel className="overflow-hidden">
            {items.map((i) => (
              <div key={i.id} className={`flex items-start gap-3 border-b border-[var(--border)] px-4 py-3 last:border-b-0 ${i.seen ? "opacity-60" : ""}`}>
                <Tick on={!!i.seen} tone="blue" label={`Handled: ${i.text}`} onChange={() => act({ action: "seen", id: i.id, done: !i.seen }, tickIvion(i.id, !i.seen))} />
                <div className="min-w-0 flex-1">
                  <div className={`text-sm ${i.seen ? "text-[var(--muted)] line-through" : ""}`}>
                    {i.text} <span className="text-[var(--muted)]">on {i.site}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--faint)] [overflow-wrap:anywhere]">
                    {i.project ? `${i.project} · ` : ""}
                    {fmtWhen(i.at)}
                    {i.detail ? ` · ${i.detail}` : ""}
                    {i.seen ? ` · handled by ${firstName(i.seen.by)}` : ""}
                  </div>
                </div>
              </div>
            ))}
          </Panel>
        </section>
      ))}
    </div>
  );
}

// ---------- Tasks ----------

function TasksTab({ data, act }: { data: TodoData; act: Act }) {
  const open = data.tasks.filter((t) => !t.done);
  const done = data.tasks.filter((t) => t.done);
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-5">
        {open.length === 0 ? (
          <Panel className="px-4 py-4 text-sm text-[var(--muted)]">No open tasks.</Panel>
        ) : (
          <div className="space-y-2">
            {open.map((t) => (
              <TaskRow key={t.id} t={t} act={act} withDelete />
            ))}
          </div>
        )}
        {done.length > 0 && (
          <section>
            <h2 className="mb-2 text-sm font-semibold text-[var(--muted)]">Done</h2>
            <div className="space-y-2">
              {done.map((t) => (
                <TaskRow key={t.id} t={t} act={act} withDelete />
              ))}
            </div>
          </section>
        )}
      </div>
      <Panel className="h-fit p-4">
        <h3 className="mb-3 text-xs font-semibold text-[var(--faint)]">Add a task</h3>
        <AddTask act={act} />
        <p className="mt-3 text-xs text-[var(--faint)]">A repeating task comes back unticked each day, weekday or week.</p>
      </Panel>
    </div>
  );
}

// One task as a card: tick, title, its details as chips, a comment badge and
// an arrow that opens the comments.
function TaskRow({ t, act, withDelete }: { t: TaskTodo; act: Act; withDelete?: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const comments = t.comments || [];
  const last = comments[comments.length - 1];
  const dueLeft = t.due ? Math.round((Date.parse(t.due + "T00:00:00") - Date.parse(new Date().toDateString())) / 86_400_000) : undefined;
  const dueTone =
    dueLeft === undefined || t.done ? "border-[var(--border)] text-[var(--muted)]" : dueLeft < 0 ? "border-[var(--red)]/50 text-[var(--red)]" : dueLeft <= 1 ? "border-[var(--amber)]/50 text-[var(--amber)]" : "border-[var(--border)] text-[var(--muted)]";
  const send = () => {
    const v = text.trim();
    if (!v) return;
    const temp = { id: `tmp-${Date.now()}`, by: ME, at: nowIso(), text: v };
    void act({ action: "task-comment", id: t.id, text: v }, (d) => {
      const x = d.tasks.find((y) => y.id === t.id);
      if (x) x.comments = [...(x.comments || []), temp];
      return d;
    });
    setText("");
  };
  const chip = "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px]";

  return (
    <div
      className={`rounded-xl border bg-[var(--surface)] transition-colors ${open ? "border-[var(--border-strong)]" : "border-[var(--border)] hover:border-[var(--border-strong)]"} ${t.done ? "opacity-60" : ""}`}
    >
      <div className="flex items-start gap-3 px-3.5 py-3">
        <Tick on={!!t.done} label={`Done: ${t.text}`} onChange={() => act({ action: "task-done", id: t.id, done: !t.done }, tickTask(t.id, !t.done))} />
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="min-w-0 flex-1 text-left">
          <span className={`block text-sm font-medium [overflow-wrap:anywhere] ${t.done ? "text-[var(--muted)] line-through" : ""}`}>{t.text}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {t.repeat !== "none" && (
              <span className={`${chip} border-[var(--accent)]/40 text-[var(--accent)]`}>
                <RepeatIcon size={11} /> {REPEAT[t.repeat]}
              </span>
            )}
            {t.due && (
              <span className={`${chip} ${dueTone}`}>
                {dueLeft !== undefined && !t.done && dueLeft < 0 ? `Overdue · ${fmtDay(t.due)}` : dueLeft === 0 && !t.done ? "Due today" : `Due ${fmtDay(t.due)}`}
              </span>
            )}
            <span className="text-[11px] text-[var(--faint)]">
              {t.done ? `Done by ${firstName(t.done.by)}, ${fmtWhen(t.done.at)}` : `Added by ${firstName(t.createdBy)}, ${fmtWhen(t.createdAt)}`}
            </span>
          </span>
          {!open && last && (
            <span className="mt-1.5 block truncate text-xs text-[var(--muted)]">
              <span className="text-[var(--faint)]">{last.by === ME ? "You" : firstName(last.by)}:</span> {last.text}
            </span>
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-label={comments.length ? `${comments.length} comment${comments.length === 1 ? "" : "s"}, ${open ? "hide" : "show"}` : `Add a comment`}
            title={comments.length ? `${comments.length} comment${comments.length === 1 ? "" : "s"}` : "No comments yet"}
            className={`inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs transition-colors ${
              comments.length ? "bg-[var(--accent)]/15 text-[var(--accent)] hover:bg-[var(--accent)]/25" : "text-[var(--faint)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
            }`}
          >
            <MessageSquare size={13} fill={comments.length ? "currentColor" : "none"} fillOpacity={comments.length ? 0.25 : 0} />
            {comments.length > 0 && <span className="num font-medium">{comments.length}</span>}
          </button>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? "Hide comments" : "Show comments"}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
          >
            <ChevronDown size={15} className={`transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
          {withDelete && (
            <button
              aria-label={`Delete task ${t.text}`}
              onClick={() => {
                if (window.confirm(`Delete the task "${t.text}"?`))
                  act({ action: "task-delete", id: t.id }, (d) => ({ ...d, tasks: d.tasks.filter((x) => x.id !== t.id) }));
              }}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--faint)] hover:bg-[var(--surface-2)] hover:text-[var(--red)]"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="border-t border-[var(--border)] px-3.5 pb-3 pt-2.5">
          <div className="mb-2 text-[11px] font-medium text-[var(--faint)]">Comments</div>
          {comments.length === 0 ? (
            <p className="mb-2 text-xs text-[var(--faint)]">No comments yet. Write the first one below.</p>
          ) : (
            <ul className="mb-2.5 space-y-2.5">
              {comments.map((c) => {
                const who = c.by === ME ? "You" : c.by;
                const initials = who
                  .split(/\s+/)
                  .map((w) => w[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase();
                return (
                  <li key={c.id} className="group flex items-start gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-[10px] font-semibold text-[var(--muted)]" aria-hidden>
                      {initials}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] text-[var(--faint)]">
                        <span className="text-[var(--muted)]">{who}</span> · {fmtWhen(c.at)}
                      </div>
                      <p className="mt-0.5 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{c.text}</p>
                    </div>
                    <button
                      type="button"
                      aria-label="Delete comment"
                      onClick={() => {
                        if (window.confirm("Delete this comment?"))
                          act({ action: "task-comment-delete", id: t.id, commentId: c.id }, (d) => {
                            const x = d.tasks.find((y) => y.id === t.id);
                            if (x) x.comments = (x.comments || []).filter((y) => y.id !== c.id);
                            return d;
                          });
                      }}
                      className="text-[var(--faint)] opacity-0 hover:text-[var(--red)] focus:opacity-100 group-hover:opacity-100"
                    >
                      <X size={13} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={1}
              maxLength={1000}
              placeholder="Write a comment (Enter to post, Shift+Enter for a new line)"
              aria-label={`Comment on ${t.text}`}
              className="min-h-9 flex-1 resize-y rounded-md border border-[var(--border)] bg-[var(--bg)]/40 px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
            />
            <Button type="submit" variant="primary" className="h-9 px-3" disabled={!text.trim()} aria-label="Post comment">
              <Send size={14} />
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}

function AddTask({ act, compact }: { act: Act; compact?: boolean }) {
  const [text, setText] = useState("");
  const [repeat, setRepeat] = useState<Repeat>("none");
  const [due, setDue] = useState("");
  const add = () => {
    const t = text.trim();
    if (!t) return;
    const temp: TaskTodo = { id: `tmp-${Date.now()}`, text: t, repeat, due: due || undefined, createdBy: ME, createdAt: nowIso() };
    void act({ action: "task-add", text: t, repeat, due: due || undefined }, (d) => ({ ...d, tasks: [temp, ...d.tasks] }));
    setText("");
    setDue("");
    setRepeat("none");
  };
  return (
    <form
      className="space-y-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Check the IVION upload queue" className={inputClass} aria-label="Task" maxLength={200} />
      <div className={`grid gap-2 ${compact ? "grid-cols-2" : "grid-cols-2"}`}>
        <select value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)} className={inputClass} aria-label="Repeat">
          {(Object.keys(REPEAT) as Repeat[]).map((r) => (
            <option key={r} value={r}>
              {REPEAT[r]}
            </option>
          ))}
        </select>
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inputClass} aria-label="Due date (optional)" />
      </div>
      <Button type="submit" variant="primary" className="w-full" disabled={!text.trim()}>
        <Plus size={15} /> Add task
      </Button>
    </form>
  );
}

export default function TodoPage() {
  return (
    <Suspense>
      <TodoInner />
    </Suspense>
  );
}
