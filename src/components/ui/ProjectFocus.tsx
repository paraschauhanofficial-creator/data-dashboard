"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { ArrowUpRight, X } from "lucide-react";

// ?project=804 on any page: show that project only, with a bar that says so
// and leads to its project page. Sub-projects: 804-1 shows under 804.

export const mainNo = (no: string) => no.split(/[-.]/)[0];

// The project the page was opened at (from ?project=), and how to drop it.
export function useProjectParam(): [string, () => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const no = (params.get("project") || "").replace(/^p\s*-?\s*/i, "").trim();
  const clear = useCallback(() => {
    const next = new URLSearchParams(params.toString());
    next.delete("project");
    const q = next.toString();
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
  }, [params, router, pathname]);
  return [no, clear];
}

// Does a project (and its sub-projects) belong to the one asked for?
export function inProject(asked: string, no: string, subs: string[] = []) {
  if (!asked) return true;
  return [no, ...subs].some((n) => n === asked || mainNo(n) === asked || n === mainNo(asked));
}

export default function ProjectFocus({ no, onClear, count }: { no: string; onClear: () => void; count?: number }) {
  if (!no) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-sm">
      <span>
        Showing <span className="num font-semibold text-[var(--accent)]">P{no}</span> only
        {count === 0 && <span className="text-[var(--muted)]">: nothing for it on this page</span>}
      </span>
      <Link href={`/project/${encodeURIComponent(no)}`} className="inline-flex items-center gap-0.5 text-[var(--accent)] hover:underline">
        Project page <ArrowUpRight size={13} />
      </Link>
      <button type="button" onClick={onClear} className="ml-auto inline-flex items-center gap-1 text-[var(--muted)] hover:text-[var(--text)]">
        <X size={14} /> Show all
      </button>
    </div>
  );
}

// A project's other pages, in one line (inside a project's dropdown).
const PAGES = [
  { id: "project", label: "Project page", href: (n: string) => `/project/${encodeURIComponent(n)}` },
  { id: "board", label: "Board", href: (n: string) => `/board?project=${encodeURIComponent(n)}` },
  { id: "ivion", label: "IVION", href: (n: string) => `/ivion?project=${encodeURIComponent(n)}` },
  { id: "data", label: "Data", href: (n: string) => `/data?project=${encodeURIComponent(n)}` },
  { id: "time-tracking", label: "Time Tracking", href: (n: string) => `/time-tracking?project=${encodeURIComponent(n)}` },
] as const;
export type ProjectPageId = (typeof PAGES)[number]["id"];

export function ProjectLinks({ no, here, className = "" }: { no: string; here?: ProjectPageId; className?: string }) {
  return (
    <p className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${className}`}>
      <span className="num text-[var(--faint)]">P{no} on:</span>
      {PAGES.filter((x) => x.id !== here).map((x) => (
        <Link key={x.id} href={x.href(no)} className="text-[var(--accent)] hover:underline">
          {x.label}
        </Link>
      ))}
    </p>
  );
}
