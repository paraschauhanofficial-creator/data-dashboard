"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { getSnapshot, useSnapshotUpdates } from "@/lib/use-snapshot";
import { BOARD_STAGES, type BoardData } from "@/lib/board-types";

// Dashboard: how many projects are at each stage (Oversight Board), each a
// link to the Board showing them; and the ones that need a look.
export default function BoardStrip() {
  const [b, setB] = useState<BoardData | null>(null);
  const load = useCallback(async () => {
    const d = await getSnapshot<BoardData>("board", "/api/board").catch(() => null);
    if (d) setB(d);
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);
  useSnapshotUpdates(["board"], load);
  if (!b) return null;

  const open = b.rows.filter((r) => r.cells.delivered.state !== "done");
  const at = BOARD_STAGES.map((_, i) => open.filter((r) => r.at === i).length);
  const due = b.rows.filter((r) => r.daysLeft != null && r.daysLeft <= 7).length;
  const overdue = b.rows.filter((r) => r.daysLeft != null && r.daysLeft < 0).length;
  const fresh = b.rows.filter((r) => r.newData).length;
  const max = Math.max(1, ...at);

  return (
    <section className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 md:p-5">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Where projects are</h2>
          <p className="text-xs text-[var(--faint)]">{open.length} projects not delivered yet, by the stage they are at now</p>
        </div>
        <Link href="/board" className="inline-flex shrink-0 items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--accent)]">
          Board <ArrowUpRight size={13} />
        </Link>
      </div>
      <div className="grid grid-cols-3 gap-[3px] rounded-[7px] bg-[var(--bg)] p-[3px] md:grid-cols-6">
        {BOARD_STAGES.map((s, i) => (
          <Link
            key={s.key}
            href={`/board?show=at-${s.key}`}
            className="group relative overflow-hidden rounded-[4px] bg-[var(--surface-2)] px-3 py-2.5 hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          >
            <span className="absolute inset-x-0 bottom-0 bg-[var(--accent)]/20" style={{ height: `${(at[i] / max) * 100}%` }} />
            <span className="relative block text-[11px] text-[var(--muted)]">{s.label}</span>
            <span className="num relative block text-xl font-semibold">{at[i]}</span>
          </Link>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <Link href="/board?show=due" className={`rounded-md border px-2.5 py-1 hover:brightness-110 ${overdue ? "border-[var(--red)]/45 text-[var(--red)]" : "border-[var(--border)] text-[var(--muted)]"}`}>
          {due} due within 7 days{overdue ? `, ${overdue} overdue` : ""}
        </Link>
        <Link href="/board?show=newdata" className={`rounded-md border px-2.5 py-1 hover:brightness-110 ${fresh ? "border-[var(--accent)]/45 text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)]"}`}>
          {fresh} with new data
        </Link>
        <Link href="/board?show=done" className="rounded-md border border-[var(--border)] px-2.5 py-1 text-[var(--muted)] hover:brightness-110">
          {b.rows.filter((r) => [r, ...r.subs].some((x) => x.cells.delivered.state === "current")).length} ready to deliver
        </Link>
      </div>
    </section>
  );
}
