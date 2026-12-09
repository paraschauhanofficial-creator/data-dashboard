"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import SyncHubStatus from "@/components/SyncHubStatus";

const tabs = [
  { href: "/", label: "Dashboard" },
  { href: "/projects", label: "Projects" },
  { href: "/data", label: "Data" },
  { href: "/ivion", label: "IVION" },
  { href: "/time-tracking", label: "Time Tracking" },
  { href: "/synchub", label: "SyncHub" },
];

export default function Navbar() {
  const pathname = usePathname();

  function isActive(href: string) {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(href + "/");
  }

  return (
    <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
      <nav
        aria-label="Sections"
        className="scroll-x flex max-w-full items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1"
      >
        {tabs.map((tab) => {
          const active = isActive(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors md:px-3.5 ${
                active
                  ? "bg-[var(--surface-2)] text-[var(--text)]"
                  : "text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      <SyncHubStatus />
    </div>
  );
}
