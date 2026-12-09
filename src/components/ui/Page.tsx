import Navbar from "@/components/Navbar";
import HeaderActions from "@/components/HeaderActions";

// The frame every page shares: title, account menu, tabs + SyncHub status,
// and an optional primary action. Same widths and spacing everywhere.
export function PageShell({
  title,
  subtitle,
  action,
  children,
  hideArchive,
}: {
  title: string;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  hideArchive?: boolean;
}) {
  return (
    <main className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <div className="w-full px-4 pb-12 pt-5 md:px-8 md:pt-6">
        <header className="mb-5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-wide [overflow-wrap:anywhere] md:text-2xl">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-[var(--muted)]">{subtitle}</p>}
          </div>
          <HeaderActions hideArchive={hideArchive} />
        </header>
        <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <Navbar />
          {action && <div className="flex shrink-0 gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">{action}</div>}
        </div>
        {children}
      </div>
    </main>
  );
}

export function PageLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-sm text-[var(--muted)]">
      Loading…
    </main>
  );
}

// A bordered surface used for tables, lists and panels.
export function Panel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-xl border border-[var(--border)] bg-[var(--surface)] ${className}`}>
      {children}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="px-6 py-12 text-center">
      <p className="text-sm font-medium text-[var(--text)]">{title}</p>
      {children && <p className="mt-1 text-sm text-[var(--muted)]">{children}</p>}
    </div>
  );
}
