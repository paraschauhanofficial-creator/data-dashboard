type Accent = "blue" | "amber" | "green" | "red" | "neutral";

type CardProps = {
  title: string;
  value: string | number;
  accent?: Accent;
  hint?: string;
};

const accentVar: Record<Accent, string> = {
  blue: "var(--accent)",
  amber: "var(--amber)",
  green: "var(--green)",
  red: "var(--red)",
  neutral: "var(--faint)",
};

export default function Card({
  title,
  value,
  accent = "neutral",
  hint,
}: CardProps) {
  return (
    <div className="relative h-full overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 md:p-5">
      {/* status accent strip */}
      <span
        aria-hidden
        className="absolute left-0 top-0 h-full w-[3px]"
        style={{ backgroundColor: accentVar[accent] }}
      />

      <p className="text-xs font-medium tracking-wide text-[var(--faint)]">
        {title}
      </p>

      <div className="mt-3 flex items-end gap-2">
        <span className="num text-3xl font-semibold leading-none text-[var(--text)]">
          {value}
        </span>
        {hint && (
          <span className="mb-0.5 text-xs text-[var(--muted)]">{hint}</span>
        )}
      </div>
    </div>
  );
}
