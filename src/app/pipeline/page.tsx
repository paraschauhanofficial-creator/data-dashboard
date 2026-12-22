"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getSnapshot, useSnapshotUpdates } from "@/lib/use-snapshot";
import SortSelect from "@/components/ui/SortSelect";
import { dayMs, sortProjects, type ProjectSort } from "@/lib/sort-projects";
import Link from "next/link";
import { AlertTriangle, Clock, Users } from "lucide-react";
import { PageShell, Panel } from "@/components/ui/Page";
import SubTabs, { OVERSIGHT_TABS } from "@/components/ui/SubTabs";
import { inputClass } from "@/components/ui/Controls";
import { STAGES, type PipelineData, type PipelineItem } from "@/lib/pipeline-types";

const fmtDay = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const fmtSince = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
const left = (d: number) => (d < 0 ? `${-d}d overdue` : d === 0 ? "Due today" : d === 1 ? "Due tomorrow" : `Due in ${d}d`);

export default function PipelinePage() {
  const [data, setData] = useState<PipelineData | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [client, setClient] = useState("");
  const [stuckOnly, setStuckOnly] = useState(false);
  const [showDelivered, setShowDelivered] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await getSnapshot<PipelineData>("pipeline", "/api/pipeline");
      if (!d) return;
      setData(d);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the pipeline");
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);
  // Reloaded when its saved result is updated (no timers).
  useSnapshotUpdates(["pipeline"], load);

  const [sort, setSort] = useState<ProjectSort>("attention");
  const clients = useMemo(() => [...new Set((data?.items || []).map((i) => i.client).filter(Boolean) as string[])].sort(), [data]);
  const shown = useMemo(
    () =>
      (data?.items || []).filter(
        (i) =>
          (!q || `${i.no} ${i.name} ${i.client || ""}`.toLowerCase().includes(q.toLowerCase())) &&
          (!client || i.client === client) &&
          (!stuckOnly || i.stuck !== "no" || (i.risk && i.risk.level !== "ok"))
      ),
    [data, q, client, stuckOnly]
  );
  const risks = shown
    .filter((i) => i.risk && i.risk.level !== "ok")
    .sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0));
  const stages = STAGES.filter((s) => showDelivered || s.key !== "delivered");

  return (
    <PageShell
      title="Pipeline"
      subtitle="Where every active project is, how long it has been there, and which deliveries are at risk. Stages come from Tijori, IVION and the ticks on the To-do page."
    >
      <SubTabs label="Oversight sections" tabs={OVERSIGHT_TABS} active="pipeline" />
      {error && <div className="mb-4 rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-3 py-2 text-sm text-[var(--red)]">{error}</div>}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a project" aria-label="Find a project" className={`${inputClass} max-w-xs`} />
        <select value={client} onChange={(e) => setClient(e.target.value)} aria-label="Client" className={`${inputClass} max-w-[220px]`}>
          <option value="">All clients</option>
          {clients.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <SortSelect value={sort} onChange={setSort} newestLabel="Newest in the stage" />
        <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--muted)]">
          <input type="checkbox" checked={stuckOnly} onChange={(e) => setStuckOnly(e.target.checked)} className="accent-[var(--accent)]" />
          Stuck or at risk only
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--muted)]">
          <input type="checkbox" checked={showDelivered} onChange={(e) => setShowDelivered(e.target.checked)} className="accent-[var(--accent)]" />
          Show delivered
        </label>
      </div>

      {!data ? (
        <p className="text-sm text-[var(--muted)]">Loading…</p>
      ) : (
        <>
          {risks.length > 0 && (
            <Panel className="mb-5 overflow-hidden">
              <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
                <AlertTriangle size={15} className="text-[var(--red)]" />
                <h2 className="text-sm font-semibold">Deliveries at risk</h2>
                <span className="num text-sm text-[var(--muted)]">{risks.length}</span>
              </div>
              {risks.map((i) => (
                <Link
                  key={i.no}
                  href={`/project/${encodeURIComponent(i.no)}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[var(--border)] px-4 py-2.5 last:border-b-0 hover:bg-[var(--surface-2)]"
                >
                  <span
                    className={`num w-24 shrink-0 text-xs font-semibold ${i.risk!.level === "overdue" ? "text-[var(--red)]" : "text-[var(--amber)]"}`}
                  >
                    {left(i.daysLeft!)}
                  </span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="num text-[var(--muted)]">{i.no}</span> {i.name}
                    <span className="ml-2 text-xs text-[var(--faint)]">{i.client}</span>
                  </span>
                  <span className="text-xs text-[var(--muted)] md:w-[46%]">{i.risk!.why}</span>
                </Link>
              ))}
            </Panel>
          )}

          <div className="flex gap-3 overflow-x-auto pb-3">
            {stages.map((s) => {
              // Needs attention first: longest in the stage. Newest added: newest in the stage.
              const items = sortProjects(
                shown.filter((i) => i.stage === s.key).sort((a, b) => b.days - a.days),
                sort,
                (i) => i.no,
                (i) => dayMs(i.since)
              );
              return (
                <section key={s.key} className="flex w-[290px] shrink-0 flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                  <header className="border-b border-[var(--border)] px-3 py-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-sm font-semibold">{s.label}</h2>
                      <span className="num text-sm text-[var(--muted)]">{items.length}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-[var(--faint)]">
                      {s.hint}
                      {s.limit ? ` · stuck after ${s.limit} days` : ""}
                    </p>
                  </header>
                  <div className="max-h-[62vh] space-y-2 overflow-y-auto p-2">
                    {items.length === 0 && <p className="px-1 py-2 text-xs text-[var(--faint)]">Nothing here.</p>}
                    {items.map((i) => (
                      <Card key={i.no} i={i} />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}
    </PageShell>
  );
}

function Card({ i }: { i: PipelineItem }) {
  const stuckTone = i.stuck === "very" ? "text-[var(--red)] border-[var(--red)]/40" : i.stuck === "long" ? "text-[var(--amber)] border-[var(--amber)]/40" : "text-[var(--muted)] border-[var(--border)]";
  const riskTone = i.risk?.level === "overdue" ? "text-[var(--red)]" : i.risk?.level === "risk" ? "text-[var(--amber)]" : "text-[var(--faint)]";
  return (
    <Link
      href={`/project/${encodeURIComponent(i.no)}`}
      className="block rounded-lg border border-[var(--border)] bg-[var(--bg)]/40 p-2.5 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]"
    >
      <div className="text-sm leading-snug [overflow-wrap:anywhere]">
        <span className="num text-[var(--muted)]">{i.no}</span> {i.name}
      </div>
      {i.client && <div className="mt-0.5 truncate text-[11px] text-[var(--faint)]">{i.client}</div>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span
          className={`num inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] ${stuckTone}`}
          title={i.firstSeen ? `First seen here on ${fmtSince(i.since)}; it may have been here longer` : `In this stage since ${fmtSince(i.since)}`}
        >
          <Clock size={11} />
          {i.firstSeen ? "≥ " : ""}
          {i.days}d
        </span>
        {i.target && (
          <span className={`num text-[11px] ${riskTone}`} title={i.risk?.why}>
            {i.daysLeft !== undefined && i.stage !== "delivered" ? left(i.daysLeft) : `Target ${fmtDay(i.target)}`}
          </span>
        )}
        {i.teamsOpen && (
          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--faint)]" title={i.teamsOpen}>
            <Users size={11} /> team
          </span>
        )}
      </div>
      {i.stage !== "delivered" && i.stage !== "delivery" && <p className="mt-1.5 text-[11px] leading-snug text-[var(--muted)] [overflow-wrap:anywhere]">{i.why}</p>}
    </Link>
  );
}
