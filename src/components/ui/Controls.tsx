// Shared filter / form controls, sized the same everywhere (40 px tall).

export const fieldClass =
  "h-10 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--text)] outline-none transition-colors focus:border-[var(--accent)]/60 focus-visible:ring-2 focus-visible:ring-[var(--accent)]/30";

export const inputClass =
  "h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--text)] outline-none transition-colors placeholder:text-[var(--faint)] focus:border-[var(--accent)]/60 focus-visible:ring-2 focus-visible:ring-[var(--accent)]/30";

export function SearchBox({
  value,
  onChange,
  placeholder = "Search",
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className={`${fieldClass} w-full md:w-72 ${className}`}
    />
  );
}

export function Select({
  value,
  onChange,
  label,
  children,
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      className={`${fieldClass} min-w-0 max-w-full ${className}`}
    >
      {children}
    </select>
  );
}

export function Chip({
  active,
  onClick,
  children,
  count,
  tone = "accent",
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  count?: number;
  tone?: "accent" | "red";
}) {
  const on =
    tone === "red"
      ? "border-[var(--red)] bg-[var(--red)]/10 text-[var(--red)]"
      : "border-[var(--accent)] text-[var(--text)]";
  const off =
    tone === "red"
      ? "border-[var(--red)]/40 bg-[var(--surface)] text-[var(--red)]"
      : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`h-9 shrink-0 whitespace-nowrap rounded-full border px-3 text-sm transition-colors ${active ? on : off}`}
    >
      {children}
      {count !== undefined && <span className="num ml-1.5 opacity-60">{count}</span>}
    </button>
  );
}

// A row of chips that scrolls sideways on phones instead of wrapping.
export function ChipRow({ children }: { children: React.ReactNode }) {
  return <div className="scroll-x -mx-4 flex gap-2 px-4 md:mx-0 md:flex-wrap md:px-0">{children}</div>;
}
