"use client";

import type { CSSProperties } from "react";
import { Check, Hand } from "lucide-react";
import { BOARD_STAGES, type BoardStageKey, type Cell } from "@/lib/board-types";

// A project's six stages as a strip of blocks (Oversight Board, project page).

const fmt = (s?: string) => {
  if (!s) return "";
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : s;
};

export const STAGE_LEGEND: Record<string, CSSProperties> = {
  done: { backgroundColor: "var(--green)" },
  partial: { background: "linear-gradient(90deg, var(--amber) 50%, color-mix(in srgb, var(--amber) 18%, var(--surface-2)) 50%)" },
  current: { backgroundColor: "var(--accent-soft)", boxShadow: "inset 0 0 0 2px var(--accent)" },
  todo: { backgroundColor: "var(--surface-2)" },
  na: { background: "repeating-linear-gradient(135deg, var(--surface-2) 0 4px, var(--surface) 4px 8px)" },
};
// The slim strip's colours, for its legend.
export const SLIM_LEGEND: Record<string, CSSProperties> = {
  ...STAGE_LEGEND,
  done: { backgroundColor: "color-mix(in srgb, var(--green) 70%, var(--surface-2))" },
  current: { backgroundColor: "var(--accent)" },
};

export function cellText(c: Cell) {
  const s = c.state === "done" ? "Done" : c.state === "partial" ? "Partly done" : c.state === "current" ? "Now" : c.state === "na" ? "Not needed" : "Not yet";
  const m = c.manual ? ` · set by ${c.manual.by}, ${fmt(c.manual.at)}` : "";
  return `${s}${c.note ? `: ${c.note}` : ""}${m}`;
}

// Six stages as a strip of blocks: green done, amber filled as far as it is
// done, blue outline for where the project is now, striped when not needed.
export function StageBlocks({ cells, onCell, slim }: { cells: Record<BoardStageKey, Cell>; onCell?: (s: BoardStageKey) => void; slim?: boolean }) {
  if (slim) return <SlimBlocks cells={cells} onCell={onCell} />;
  return (
    <div className="grid grid-cols-6 gap-[3px] rounded-[7px] bg-[var(--bg)] p-[3px]">
      {BOARD_STAGES.map((s, i) => {
        const c = cells[s.key];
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
            onClick={onCell ? () => onCell(s.key) : undefined}
            disabled={!onCell}
            title={`${s.label}: ${cellText(c)}`}
            aria-label={`${s.label}: ${cellText(c)}`}
            className={`relative flex h-[30px] min-w-0 items-center justify-center gap-1 px-1 text-[11.5px] font-semibold transition-[filter] enabled:hover:brightness-110 disabled:cursor-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)] ${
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

// The same six stages as a slim strip (one-line rows on the Board): no text,
// the colours and fills carry it; the full wording is in each block's tooltip.
function SlimBlocks({ cells, onCell }: { cells: Record<BoardStageKey, Cell>; onCell?: (s: BoardStageKey) => void }) {
  return (
    <div className="grid h-3.5 grid-cols-6 gap-[2px]">
      {BOARD_STAGES.map((s, i) => {
        const c = cells[s.key];
        const pct = Math.round(Math.max(0.08, Math.min(0.95, c.part ?? 0.5)) * 100);
        const look: CSSProperties =
          c.state === "done"
            ? { backgroundColor: "color-mix(in srgb, var(--green) 70%, var(--surface-2))" }
            : c.state === "partial"
              ? { background: `linear-gradient(90deg, var(--amber) ${pct}%, color-mix(in srgb, var(--amber) 22%, var(--surface-2)) ${pct}%)` }
              : c.state === "current"
                ? { backgroundColor: "var(--accent)", boxShadow: "0 0 0 1px var(--accent), 0 0 10px color-mix(in srgb, var(--accent) 35%, transparent)" }
                : c.state === "na"
                  ? { background: "repeating-linear-gradient(135deg, var(--surface-2) 0 4px, var(--surface) 4px 8px)" }
                  : { backgroundColor: "var(--surface-2)" };
        return (
          <button
            key={s.key}
            type="button"
            onClick={onCell ? (e) => (e.stopPropagation(), onCell(s.key)) : undefined}
            disabled={!onCell}
            title={`${s.label}: ${cellText(c)}${onCell ? " (click to change)" : ""}`}
            aria-label={`${s.label}: ${cellText(c)}`}
            className={`relative min-w-0 transition-[filter] enabled:hover:brightness-125 disabled:cursor-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)] ${
              i === 0 ? "rounded-l-[4px] rounded-r-[2px]" : i === 5 ? "rounded-l-[2px] rounded-r-[4px]" : "rounded-[2px]"
            }`}
            style={look}
          >
            {c.manual && <span className="absolute -top-[3px] right-[2px] h-[5px] w-[5px] rounded-full bg-[var(--amber)] ring-1 ring-[var(--surface)]" />}
          </button>
        );
      })}
    </div>
  );
}

// "3 of 5 processed" → "3 of 5"; "Done for the earlier data (8 of 10 datasets)" → "8 of 10".
function shortNote(note?: string) {
  const m = /(\d+)\s+of\s+(\d+)/.exec(note || "");
  return m && m[1] !== "0" ? `${m[1]} of ${m[2]}` : "Partly";
}

