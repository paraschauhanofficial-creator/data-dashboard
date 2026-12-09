export type Tone = "blue" | "green" | "amber" | "red" | "neutral";

const TONE: Record<Tone, string> = {
  blue: "bg-[var(--accent)]/15 text-[var(--accent)]",
  green: "bg-[var(--green)]/15 text-[var(--green)]",
  amber: "bg-[var(--amber)]/15 text-[var(--amber)]",
  red: "bg-[var(--red)]/15 text-[var(--red)]",
  neutral: "bg-[var(--surface-2)] text-[var(--muted)]",
};

// Status label: one shape and size across the app; colour carries meaning.
export default function Pill({ tone = "neutral", children, title }: { tone?: Tone; children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex max-w-full items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs ${TONE[tone]}`}>
      <span className="truncate">{children}</span>
    </span>
  );
}

// Data pipeline status (projects.data_status).
export function dataTone(status?: string): Tone {
  if (status === "Ready for Handover") return "green";
  if (status === "Pending Alignment") return "red";
  if (!status) return "neutral";
  return "amber";
}

// IVION status label + tone, as the app has always shown it.
export function ivionView(status?: string, bundleSaved?: boolean): { label: string; tone: Tone } {
  if (status === "Pending") return { label: "Pending", tone: "red" };
  if (status === "Incoming" || status === "Processed") return { label: "Aligning", tone: "amber" };
  if (status === "Aligned" && bundleSaved) return { label: "Ready for Deletion", tone: "green" };
  return { label: status || "—", tone: "amber" };
}
