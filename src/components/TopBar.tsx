"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bell, CheckCheck, Loader2, X } from "lucide-react";
import HeaderActions from "@/components/HeaderActions";
import AppUpdate from "@/components/AppUpdate";
import SearchBox from "@/components/SearchBox";
import { startPush } from "@/lib/native-app";
import { useSyncHubPresence } from "@/components/SyncHubStatus";
import { useNotifications, type Alert, type Note, type Process } from "@/components/useNotifications";

// The bar at the top of every page: sections, what is running, the
// notification bell, SyncHub's state and the account menu.

const TABS: { href: string; label: string; also?: string[] }[] = [
  { href: "/", label: "Dashboard" },
  // Oversight: the To-do list and the Pipeline, as sub-tabs.
  { href: "/board", label: "Oversight", also: ["/todo", "/pipeline"] },
  { href: "/projects", label: "Projects" },
  { href: "/data", label: "Data" },
  { href: "/ivion", label: "IVION" },
  // Teams: Time Tracking and MOM, as sub-tabs.
  { href: "/time-tracking", label: "Teams", also: ["/mom"] },
  // SyncHub: opened from the SyncHub chip on the right.
];

const LEVEL_COLOR: Record<string, string> = {
  info: "var(--accent)",
  success: "var(--green)",
  warning: "var(--amber)",
  error: "var(--red)",
};

const KIND_LABEL: Record<string, string> = {
  ivion: "IVION",
  tijori: "Projects",
  synchub: "SyncHub",
  "teams-create": "Team creation",
  "teams-post": "Teams post",
  sync: "Sync",
  mom: "MOM",
};

// When it happened: "5 min ago" today, otherwise its date and time.
function ago(iso: string) {
  const t = Date.parse(iso);
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 12) return `${h} h ago`;
  return new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
// Found well after it happened (an older upload read later): say so.
const foundLate = (n: Note) => !!n.seen && Date.parse(n.seen) - Date.parse(n.at) > 3 * 3600000;

// A small panel under a button; closes on outside click or Escape.
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", click);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return { open, setOpen, ref };
}

const iconBtn =
  "relative flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 text-sm text-[var(--muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]";
// On a phone the panel spans the screen under the top bar (anchored to the
// button it would run off the left edge); from sm up it sits under its button.
const panel =
  "fixed inset-x-3 top-[3.75rem] z-50 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-[24rem] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl shadow-black/40";

export default function TopBar() {
  const n = useNotifications();
  const router = useRouter();
  // Inside the Android app: register this phone for push notifications.
  useEffect(() => {
    startPush((href) => router.push(href));
  }, [router]);
  return (
    <>
      <div className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)]/90 backdrop-blur supports-[backdrop-filter]:bg-[var(--bg)]/75">
        <div className="flex w-full items-center gap-3 px-4 py-2.5 md:px-8">
          <Link href="/" className="hidden shrink-0 items-baseline gap-1.5 text-sm font-semibold tracking-wide md:flex">
            <span className="text-[var(--text)]">BIMstream</span>
            <span className="font-normal text-[var(--faint)]">Data</span>
          </Link>
          <Tabs className="hidden min-w-0 flex-1 lg:flex" />
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            <SearchBox />
            <SyncHubChip />
            <ProcessMenu processes={n.processes} />
            <BellMenu {...n} />
            <HeaderActions />
          </div>
        </div>
        <Tabs className="flex px-4 pb-2 md:px-8 lg:hidden" />
        <AppUpdate />
      </div>
      <Toasts toasts={n.toasts} dismiss={n.dismiss} />
    </>
  );
}

function Tabs({ className = "" }: { className?: string }) {
  const pathname = usePathname();
  const one = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"));
  const active = (href: string) => one(href) || (TABS.find((t) => t.href === href)?.also || []).some(one);
  return (
    <nav aria-label="Sections" className={`scroll-x items-center gap-1 ${className}`}>
      {TABS.map((t) => {
        const on = active(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={`relative shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              on ? "bg-[var(--surface-2)] text-[var(--text)]" : "text-[var(--muted)] hover:text-[var(--text)]"
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

// SyncHub in one dot: green connected, blue syncing, grey offline; a red
// ring when a source is signed out. Details on the SyncHub page.
function SyncHubChip() {
  const { connected, syncing, sourceState, version } = useSyncHubPresence();
  const out = ["tijori", "navvis", "teams"].filter((k) => sourceState(k) === "out");
  const color = syncing ? "var(--accent)" : connected ? (out.length ? "var(--amber)" : "var(--green)") : "var(--red)";
  const label = syncing ? "Syncing" : connected ? (out.length ? "Sign-in needed" : "Connected") : "Offline";
  return (
    <Link
      href="/synchub"
      title={`SyncHub ${version || ""}: ${label}${out.length ? ` (${out.join(", ")} signed out)` : ""}`}
      aria-label={`SyncHub: ${label}`}
      className={iconBtn}
    >
      <span className={`h-2 w-2 rounded-full ${syncing ? "animate-pulse" : ""}`} style={{ backgroundColor: color }} />
      {/* On a phone: the dot and a short name, so it still fits next to the bell. */}
      <span className="text-[var(--text)] sm:hidden">Sync</span>
      <span className="hidden text-[var(--text)] sm:inline">SyncHub</span>
      <span className="hidden xl:inline">{label}</span>
    </Link>
  );
}

function ProcessMenu({ processes }: { processes: Process[] }) {
  const { open, setOpen, ref } = usePopover();
  const n = processes.length;
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={n ? `${n} running` : "Nothing running"}
        title={n ? `${n} running` : "Nothing running"}
        className={iconBtn}
      >
        <Loader2 size={15} className={n ? "animate-spin text-[var(--accent)] motion-reduce:animate-none" : ""} />
        <span className={`num ${n ? "text-[var(--text)]" : ""}`}>{n || ""}</span>
        <span className="hidden md:inline">{n ? "running" : "Idle"}</span>
      </button>
      {open && (
        <div className={panel} role="dialog" aria-label="Running">
          <div className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold">Running now</div>
          {!n ? (
            <p className="px-4 py-6 text-sm text-[var(--faint)]">Nothing is running. Syncs, IVION reads, team creation and Teams posts show here while they work.</p>
          ) : (
            <ul className="max-h-[60vh] divide-y divide-[var(--border)] overflow-y-auto">
              {processes.map((x) => {
                const pct = x.total ? Math.min(100, Math.round(((x.done || 0) / x.total) * 100)) : null;
                return (
                  <li key={x.id}>
                    <Link href={x.href || "#"} onClick={() => setOpen(false)} className="block px-4 py-3 hover:bg-[var(--surface-2)]">
                      <p className="truncate text-sm text-[var(--text)]">{x.title}</p>
                      {x.step && <p className="mt-0.5 line-clamp-2 text-xs text-[var(--muted)]">{x.step}</p>}
                      <div className="mt-2 flex items-center gap-2">
                        <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--surface-2)]">
                          {pct == null ? (
                            <div className="h-full w-1/3 animate-pulse rounded-full bg-[var(--accent)]" />
                          ) : (
                            <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(3, pct)}%` }} />
                          )}
                        </div>
                        {pct != null && (
                          <span className="num text-[11px] text-[var(--muted)]">
                            {x.total === 100 ? `${pct}%` : `${x.done} of ${x.total}`}
                          </span>
                        )}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

type BellProps = ReturnType<typeof useNotifications>;
type Filter = "all" | "attention" | "ivion" | "tijori" | "process" | "mom" | "synchub";
const FILTERS: [Filter, string][] = [
  ["all", "All"],
  ["attention", "Needs you"],
  ["ivion", "IVION"],
  ["tijori", "Projects"],
  ["process", "Processes"],
  ["mom", "MOM"],
  ["synchub", "SyncHub"],
];
const inFilter = (f: Filter, kind: string, level: string) =>
  f === "all" ||
  (f === "attention" && (level === "error" || level === "warning")) ||
  (f === "ivion" && kind === "ivion") ||
  (f === "tijori" && kind === "tijori") ||
  (f === "process" && ["teams-create", "teams-post", "sync"].includes(kind)) ||
  (f === "mom" && kind === "mom") ||
  (f === "synchub" && kind === "synchub");

function BellMenu({ notes, alerts, unread, urgent, seenAt, markAllRead }: BellProps) {
  const { open, setOpen, ref } = usePopover();
  const [filter, setFilter] = useState<Filter>("all");
  const count = unread + urgent;
  const shownAlerts = alerts.filter((a) => inFilter(filter, "synchub", a.level));
  const shownNotes = notes.filter((x) => inFilter(filter, x.kind, x.level)).slice(0, 80);
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={count ? `Notifications, ${count} new` : "Notifications"}
        className={iconBtn}
      >
        <Bell size={15} />
        {count > 0 && (
          <span
            className="num absolute -right-1.5 -top-1.5 min-w-[1.15rem] rounded-full px-1 text-center text-[10px] font-semibold leading-[1.15rem] text-white"
            style={{ backgroundColor: urgent ? "var(--red)" : "var(--accent)" }}
          >
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>
      {open && (
        <div className={panel} role="dialog" aria-label="Notifications">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
            <span className="text-sm font-semibold">Notifications</span>
            <button type="button" onClick={markAllRead} disabled={!unread} className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-40">
              <CheckCheck size={13} /> Mark all read
            </button>
          </div>
          <div className="scroll-x flex gap-1 border-b border-[var(--border)] px-3 py-2">
            {FILTERS.map(([f, label]) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                aria-pressed={filter === f}
                className={`shrink-0 rounded-md px-2.5 py-1 text-xs ${filter === f ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="max-h-[65vh] overflow-y-auto">
            {shownAlerts.length > 0 && (
              <div className="border-b border-[var(--border)]">
                <p className="px-4 pt-3 text-[11px] font-medium text-[var(--faint)]">Right now</p>
                <ul>
                  {shownAlerts.map((a) => (
                    <Item key={a.id} level={a.level} title={a.title} body={a.body} href={a.href} meta="SyncHub" onGo={() => setOpen(false)} />
                  ))}
                </ul>
              </div>
            )}
            {!shownNotes.length && !shownAlerts.length ? (
              <p className="px-4 py-8 text-center text-sm text-[var(--faint)]">Nothing here yet. New IVION data, Tijori changes and finished or failed processes show up here.</p>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {shownNotes.map((x: Note) => (
                  <Item
                    key={x.id}
                    level={x.level}
                    title={x.title}
                    body={x.body}
                    href={x.href}
                    meta={`${KIND_LABEL[x.kind] || x.kind} · ${ago(x.at)}${foundLate(x) ? ` · found ${ago(x.seen!)}` : ""}`}
                    unread={!seenAt || x.at > seenAt}
                    onGo={() => setOpen(false)}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Item({ level, title, body, href, meta, unread, onGo }: { level: string; title: string; body?: string; href?: string; meta: string; unread?: boolean; onGo: () => void }) {
  const inner = (
    <div className="flex gap-3 px-4 py-3">
      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: LEVEL_COLOR[level] || "var(--faint)" }} />
      <div className="min-w-0 flex-1">
        <p className={`text-sm leading-snug [overflow-wrap:anywhere] ${unread ? "font-medium text-[var(--text)]" : "text-[var(--muted)]"}`}>{title}</p>
        {body && <p className="mt-0.5 line-clamp-2 text-xs text-[var(--muted)] [overflow-wrap:anywhere]">{body}</p>}
        <p className="mt-1 text-[11px] text-[var(--faint)]">{meta}</p>
      </div>
    </div>
  );
  return (
    <li className={unread ? "bg-[var(--accent-soft)]/40" : ""}>
      {href ? (
        <Link href={href} onClick={onGo} className="block hover:bg-[var(--surface-2)]">
          {inner}
        </Link>
      ) : (
        inner
      )}
    </li>
  );
}

function Toasts({ toasts, dismiss }: { toasts: (Note | Alert)[]; dismiss: (id: string) => void }) {
  if (!toasts.length) return null;
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} role="status" className="iv-toast pointer-events-auto flex gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-2xl shadow-black/40" style={{ borderLeft: `3px solid ${LEVEL_COLOR[t.level] || "var(--accent)"}` }}>
          <div className="min-w-0 flex-1">
            {t.href ? (
              <Link href={t.href} className="text-sm font-medium text-[var(--text)] hover:underline [overflow-wrap:anywhere]">
                {t.title}
              </Link>
            ) : (
              <p className="text-sm font-medium [overflow-wrap:anywhere]">{t.title}</p>
            )}
            {t.body && <p className="mt-0.5 line-clamp-2 text-xs text-[var(--muted)]">{t.body}</p>}
          </div>
          <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="self-start text-[var(--faint)] hover:text-[var(--text)]">
            <X size={14} />
          </button>
        </div>
      ))}
      <style>{`.iv-toast{animation:ivtoast .25s ease-out}@keyframes ivtoast{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}@media (prefers-reduced-motion: reduce){.iv-toast{animation:none}}`}</style>
    </div>
  );
}
