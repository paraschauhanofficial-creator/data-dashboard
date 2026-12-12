"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

// Small, dependency-free charts for the Dashboard. Every one animates in once
// when its data first arrives, and holds still for people who prefer less
// motion.

export function useReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduce(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduce;
}

// True one frame after mount: lets CSS transitions run from their start state.
export function useEntered(ready = true) {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setEntered(true)));
    return () => cancelAnimationFrame(id);
  }, [ready]);
  return entered;
}

// Counts up to a number (once, ~0.9 s, eased).
export function CountUp({ value, className = "" }: { value: number; className?: string }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (reduce) return;
    let raf = 0;
    const from = shown;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 900);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(Math.round(from + (value - from) * e));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, reduce]);
  return <span className={`num ${className}`}>{(reduce ? value : shown).toLocaleString("en-US")}</span>;
}

export type Slice = { label: string; value: number; color: string; href?: string };

// A donut whose arcs sweep in; hovering a slice (or its legend row) shows it
// in the middle.
export function Donut({ slices, total, unit, size = 184 }: { slices: Slice[]; total?: number; unit: string; size?: number }) {
  const entered = useEntered(slices.length > 0);
  const [hover, setHover] = useState<number | null>(null);
  const sum = total ?? slices.reduce((a, s) => a + s.value, 0);
  const r = 42;
  const c = 2 * Math.PI * r;
  const gap = slices.filter((s) => s.value > 0).length > 1 ? 1.2 : 0;
  const lens = slices.map((s) => (sum ? (s.value / sum) * c : 0));
  const arcs = slices.map((s, i) => ({ ...s, len: Math.max(0, lens[i] - gap), start: lens.slice(0, i).reduce((x, y) => x + y, 0) }));
  const focus = hover != null ? slices[hover] : null;
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-6">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" role="img" aria-label={slices.map((s) => `${s.label} ${s.value}`).join(", ")}>
          <circle cx="50" cy="50" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="10" />
          {arcs.map((a, i) =>
            a.value > 0 ? (
              <circle
                key={a.label}
                cx="50"
                cy="50"
                r={r}
                fill="none"
                stroke={a.color}
                strokeWidth={hover === i ? 13 : 10}
                strokeDasharray={`${entered ? a.len : 0} ${c}`}
                strokeDashoffset={-a.start}
                strokeLinecap="butt"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                style={{
                  transition: `stroke-dasharray 900ms cubic-bezier(.2,.8,.2,1) ${i * 110}ms, stroke-width 150ms ease, opacity 150ms ease`,
                  opacity: hover == null || hover === i ? 1 : 0.35,
                }}
              />
            ) : null
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          {focus ? (
            <>
              <span className="num text-3xl font-semibold" style={{ color: focus.color }}>
                {focus.value.toLocaleString("en-US")}
              </span>
              <span className="mt-0.5 max-w-[7.5rem] text-[11px] leading-tight text-[var(--muted)]">{focus.label}</span>
              <span className="num text-[10px] text-[var(--faint)]">{sum ? Math.round((focus.value / sum) * 100) : 0}%</span>
            </>
          ) : (
            <>
              <CountUp value={sum} className="text-3xl font-semibold" />
              <span className="mt-0.5 text-[11px] text-[var(--muted)]">{unit}</span>
            </>
          )}
        </div>
      </div>
      <ul className="w-full min-w-0 space-y-1.5 text-sm">
        {slices.map((s, i) => {
          const row = (
            <>
              <span className="flex min-w-0 items-center gap-2 text-[var(--muted)]">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: s.color }} />
                <span className="truncate">{s.label}</span>
              </span>
              <span className="num text-[var(--text)]">{s.value.toLocaleString("en-US")}</span>
            </>
          );
          const cls = `flex items-center justify-between gap-3 rounded-md px-2 py-1 transition-colors ${hover === i ? "bg-[var(--surface-2)]" : ""}`;
          return (
            <li key={s.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {s.href ? (
                <Link href={s.href} className={`${cls} hover:bg-[var(--surface-2)]`}>
                  {row}
                </Link>
              ) : (
                <div className={cls}>{row}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Paired bars per day (uploaded / processed) that grow in from the baseline.
export function DayBars({ days }: { days: { day: string; uploaded: number; processed: number }[] }) {
  const entered = useEntered(days.length > 0);
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...days.flatMap((d) => [d.uploaded, d.processed]));
  const label = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const h = hover != null ? days[hover] : null;
  return (
    <div>
      <div className="mb-2 flex h-5 items-center gap-4 text-xs text-[var(--muted)]">
        {h ? (
          <span>
            <span className="text-[var(--text)]">{label(h.day)}</span> · {h.uploaded} recorded · {h.processed} processed
          </span>
        ) : (
          <>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm bg-[var(--amber)]" /> Recorded
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm bg-[var(--accent)]" /> Processed
            </span>
          </>
        )}
      </div>
      <div className="flex h-40 items-end gap-1.5" role="img" aria-label="Datasets recorded and processed per day, last 14 days">
        {days.map((d, i) => (
          <div
            key={d.day}
            className="group flex h-full flex-1 flex-col justify-end"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <div className={`flex h-full items-end justify-center gap-[2px] rounded-md px-[2px] transition-colors ${hover === i ? "bg-[var(--surface-2)]" : ""}`}>
              {(["uploaded", "processed"] as const).map((k, j) => (
                <div
                  key={k}
                  className="w-1/2 max-w-[10px] origin-bottom rounded-t-sm"
                  style={{
                    height: `${(d[k] / max) * 100}%`,
                    minHeight: d[k] ? 3 : 0,
                    backgroundColor: k === "uploaded" ? "var(--amber)" : "var(--accent)",
                    transform: `scaleY(${entered ? 1 : 0})`,
                    transition: `transform 700ms cubic-bezier(.2,.8,.2,1) ${i * 35 + j * 60}ms`,
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] text-[var(--faint)]">
        <span>{days[0] ? label(days[0].day) : ""}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

// A horizontal stage bar (the IVION pipeline): each stage a segment, widths
// easing in from zero.
export function StageBar({ stages }: { stages: Slice[] }) {
  const entered = useEntered(stages.length > 0);
  const sum = stages.reduce((a, s) => a + s.value, 0) || 1;
  return (
    <div className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--surface-2)]">
      {stages.map((s, i) => (
        <div
          key={s.label}
          title={`${s.label}: ${s.value}`}
          style={{
            width: entered ? `${(s.value / sum) * 100}%` : "0%",
            backgroundColor: s.color,
            transition: `width 900ms cubic-bezier(.2,.8,.2,1) ${i * 90}ms`,
          }}
        />
      ))}
    </div>
  );
}
