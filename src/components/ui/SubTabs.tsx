"use client";

import Link from "next/link";

// The second row of tabs under a main tab (Teams → Time Tracking, MOM;
// IVION → Processing, Dataset management, …). Either links (each tab is its
// own page) or buttons (tabs inside one page).
export type SubTab = { id: string; label: string; href?: string; count?: number | null; dot?: "amber" | "red" | "green" | "blue" };

const DOT: Record<NonNullable<SubTab["dot"]>, string> = {
  amber: "var(--amber)",
  red: "var(--red)",
  green: "var(--green)",
  blue: "var(--accent)",
};

export default function SubTabs({ tabs, active, onPick, label }: { tabs: SubTab[]; active: string; onPick?: (id: string) => void; label: string }) {
  return (
    <nav aria-label={label} className="mb-5 flex gap-1 overflow-x-auto border-b border-[var(--border)]">
      {tabs.map((t) => {
        const on = t.id === active;
        const cls = `relative -mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm transition-colors ${
          on ? "border-[var(--accent)] font-medium text-[var(--text)]" : "border-transparent text-[var(--muted)] hover:text-[var(--text)]"
        }`;
        const inner = (
          <>
            {t.dot && <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: DOT[t.dot] }} />}
            {t.label}
            {t.count != null && (
              <span className={`num rounded-full px-1.5 text-xs ${on ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "bg-[var(--surface-2)] text-[var(--faint)]"}`}>{t.count}</span>
            )}
          </>
        );
        return t.href ? (
          <Link key={t.id} href={t.href} aria-current={on ? "page" : undefined} className={cls}>
            {inner}
          </Link>
        ) : (
          <button key={t.id} type="button" aria-pressed={on} onClick={() => onPick?.(t.id)} className={cls}>
            {inner}
          </button>
        );
      })}
    </nav>
  );
}

// Oversight: the To-do sections and the Pipeline, in one row.
export const OVERSIGHT_TABS: SubTab[] = [
  { id: "board", label: "Board", href: "/board" },
  { id: "list", label: "List", href: "/todo" },
  { id: "pipeline", label: "Pipeline", href: "/pipeline" },
  { id: "checks", label: "Project checks", href: "/todo?tab=checks" },
  { id: "deliveries", label: "Deliveries", href: "/todo?tab=deliveries" },
  { id: "ivion", label: "IVION updates", href: "/todo?tab=ivion" },
  { id: "tasks", label: "Tasks", href: "/todo?tab=tasks" },
];

export const TEAMS_TABS: SubTab[] = [
  { id: "time-tracking", label: "Time Tracking", href: "/time-tracking" },
  { id: "mom", label: "MOM", href: "/mom" },
];
