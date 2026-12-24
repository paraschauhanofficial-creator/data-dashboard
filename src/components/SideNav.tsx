"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronsLeft,
  ChevronsRight,
  Database,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  Menu,
  RefreshCw,
  ScanLine,
  Users,
  X,
} from "lucide-react";
import { useSyncHubPresence } from "@/components/SyncHubStatus";

// The sections, in a menu on the left: full width with names, or narrow with
// only icons (the choice is kept in this browser). On a phone it slides in
// from the left from the menu button in the top bar.

type Section = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  also?: string[];
  subs?: { href: string; label: string }[];
};
export const SECTIONS: Section[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  {
    href: "/board",
    label: "Oversight",
    icon: ListChecks,
    also: ["/todo", "/pipeline"],
    subs: [
      { href: "/board", label: "Board" },
      { href: "/todo", label: "List" },
      { href: "/pipeline", label: "Pipeline" },
    ],
  },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/data", label: "Data", icon: Database },
  { href: "/ivion", label: "IVION", icon: ScanLine },
  {
    href: "/time-tracking",
    label: "Teams",
    icon: Users,
    also: ["/mom"],
    subs: [
      { href: "/time-tracking", label: "Time Tracking" },
      { href: "/mom", label: "MOM" },
    ],
  },
  { href: "/synchub", label: "SyncHub", icon: RefreshCw },
];

const KEY = "nav";
// The page leaves room for the menu through --nav-w (globals.css); the class
// is set before paint by the script in layout.tsx, so nothing jumps.
function setMini(mini: boolean) {
  document.documentElement.classList.toggle("nav-mini", mini);
  try {
    localStorage.setItem(KEY, mini ? "mini" : "full");
  } catch {}
}

function useActive() {
  const pathname = usePathname() || "/";
  const one = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(href + "/");
  return {
    one,
    section: (s: Section) => one(s.href) || (s.also || []).some(one),
  };
}

// The menu on the left (tablet and desktop).
export default function SideNav() {
  const [mini, setMiniState] = useState(false);
  useEffect(() => {
    const t = setTimeout(
      () =>
        setMiniState(document.documentElement.classList.contains("nav-mini")),
      0,
    );
    return () => clearTimeout(t);
  }, []);
  const toggle = () => {
    setMini(!mini);
    setMiniState(!mini);
  };
  return (
    <aside
      aria-label="Sections"
      className="fixed inset-y-0 left-0 z-40 hidden w-[var(--nav-w)] flex-col overflow-hidden border-r border-[var(--border)] bg-[var(--surface)] transition-[width] duration-200 motion-reduce:transition-none md:flex"
    >
      <Link
        href="/"
        className="flex h-[3.55rem] shrink-0 items-center gap-2 border-b border-[var(--border)] px-4"
        title="BIMstream Data"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-sm font-bold text-white">
          B
        </span>
        {!mini && (
          <span className="flex items-baseline gap-1.5 truncate text-sm font-semibold tracking-wide">
            BIMstream{" "}
            <span className="font-normal text-[var(--faint)]">Data</span>
          </span>
        )}
      </Link>
      <NavList mini={mini} />
      <button
        type="button"
        onClick={toggle}
        aria-label={mini ? "Show the menu with names" : "Show only icons"}
        title={mini ? "Expand menu" : "Collapse to icons"}
        className="m-2 flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
      >
        {mini ? (
          <ChevronsRight size={17} className="shrink-0" />
        ) : (
          <ChevronsLeft size={17} className="shrink-0" />
        )}
        {!mini && "Collapse"}
      </button>
    </aside>
  );
}

function NavList({ mini, onGo }: { mini: boolean; onGo?: () => void }) {
  const { one, section } = useActive();
  const { connected, syncing, sourceState } = useSyncHubPresence();
  const out = ["tijori", "navvis", "teams"].some(
    (k) => sourceState(k) === "out",
  );
  const syncColor = syncing
    ? "var(--accent)"
    : connected
      ? out
        ? "var(--amber)"
        : "var(--green)"
      : "var(--red)";
  return (
    <nav className="flex-1 overflow-y-auto px-2 py-3">
      <ul className="space-y-0.5">
        {SECTIONS.map((s) => {
          const on = section(s);
          const Icon = s.icon;
          return (
            <li key={s.href}>
              <Link
                href={s.href}
                onClick={onGo}
                aria-current={on ? "page" : undefined}
                title={mini ? s.label : undefined}
                className={`relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                  on
                    ? "bg-[var(--accent-soft)] text-[var(--text)]"
                    : "text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
                } ${mini ? "justify-center px-0" : ""}`}
              >
                {on && (
                  <span className="absolute inset-y-2 left-0 w-[3px] rounded-r bg-[var(--accent)]" />
                )}
                <span className="relative shrink-0">
                  <Icon
                    size={18}
                    className={on ? "text-[var(--accent)]" : ""}
                  />
                  {s.href === "/synchub" && (
                    <span
                      className="absolute -right-1 -top-1 h-2 w-2 rounded-full ring-2 ring-[var(--surface)]"
                      style={{ backgroundColor: syncColor }}
                    />
                  )}
                </span>
                {!mini && <span className="truncate">{s.label}</span>}
              </Link>
              {!mini && on && s.subs && (
                <ul className="mb-1 ml-[2.1rem] mt-0.5 space-y-0.5 border-l border-[var(--border)] pl-2">
                  {s.subs.map((x) => (
                    <li key={x.href}>
                      <Link
                        href={x.href}
                        onClick={onGo}
                        className={`block rounded-md px-2 py-1.5 text-[13px] ${one(x.href) ? "font-medium text-[var(--text)]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}
                      >
                        {x.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

// Phone: the menu button in the top bar, and the menu sliding in from the left.
export function MobileNav() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", key);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", key);
      document.body.style.overflow = "";
    };
  }, [open]);
  const current = SECTIONS.find((s) =>
    s.href === "/"
      ? pathname === "/"
      : [s.href, ...(s.also || [])].some(
          (h) => pathname === h || pathname?.startsWith(h + "/"),
        ),
  );
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open the menu"
        aria-expanded={open}
        className="flex h-9 shrink-0 items-center gap-2 rounded-lg border border-[var(--border)] px-2.5 text-sm text-[var(--text)] md:hidden"
      >
        <Menu size={17} />
        <span className="max-w-[6.5rem] truncate">
          {current?.label || "Menu"}
        </span>
      </button>
      {/* On the page body: the top bar's blur would otherwise clip it. */}
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[70] md:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Sections"
          >
            <button
              type="button"
              aria-label="Close the menu"
              onClick={() => setOpen(false)}
              className="nav-fade absolute inset-0 bg-black/55"
            />
            <div className="nav-slide absolute inset-y-0 left-0 flex w-[min(17rem,82vw)] flex-col border-r border-[var(--border)] bg-[var(--surface)] shadow-2xl shadow-black/50">
              <div className="flex h-14 items-center justify-between border-b border-[var(--border)] px-4">
                <span className="flex items-baseline gap-1.5 text-sm font-semibold tracking-wide">
                  BIMstream{" "}
                  <span className="font-normal text-[var(--faint)]">Data</span>
                </span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close the menu"
                  className="rounded-md p-1.5 text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <X size={18} />
                </button>
              </div>
              <NavList mini={false} onGo={() => setOpen(false)} />
            </div>
            <style>{`.nav-slide{animation:navslide .2s ease-out}.nav-fade{animation:navfade .2s ease-out}@keyframes navslide{from{transform:translateX(-100%)}to{transform:none}}@keyframes navfade{from{opacity:0}to{opacity:1}}@media (prefers-reduced-motion: reduce){.nav-slide,.nav-fade{animation:none}}`}</style>
          </div>,
          document.body,
        )}
    </>
  );
}
