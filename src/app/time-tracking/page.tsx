"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import { supabase } from "@/lib/supabase";
import Navbar from "@/components/Navbar";
import HeaderActions from "@/components/HeaderActions";
import Card from "@/components/ui/Card";

type SheetKey = "pc" | "arch" | "mep" | "dwg" | "pdf" | "qc";
type SheetView = {
  key: SheetKey;
  state: "ok" | "miss" | "na" | "extra";
  hours: number;
  people: Record<string, number>;
  lastEntry?: string | null;
  daysLogged?: number;
  why?: string;
};
type ProjectView = {
  no: string;
  parent?: string | null;
  name?: string;
  client?: string;
  status?: string;
  projectStatus?: string;
  source: "active" | "archive" | "projects";
  teamKnown: boolean;
  category?: string;
  added?: string;
  target?: string;
  deliveredOn?: string;
  team: { arch?: string; mep?: string; qc?: string; pm?: string };
  tijoriArea?: string;
  deliverables?: string[];
  deliverablesNotes?: string;
  tracker?: {
    file?: string;
    path: string;
    modified?: string;
    modifiedBy?: string;
    areaSf?: number | null;
    tier?: string | null;
    error?: string | null;
    others: number;
    shared?: boolean;
  } | null;
  sheets: SheetView[];
  totalHours: number;
  lastEntry?: string | null;
  evaluated: boolean;
  pendingRead?: boolean;
  issues: string[];
  stale: boolean;
  complete: boolean;
};
type Payload = {
  tijoriUpdatedAt?: string;
  trackersUpdatedAt?: string;
  lastScanAt?: string;
  scan?: { found?: number; read?: number; failed?: number; pending?: number };
  trackerCount: number;
  projects: ProjectView[];
  unmatched: { file?: string; site?: string; path: string; modified?: string }[];
  now: string;
};

const LABEL: Record<SheetKey, string> = {
  pc: "PC",
  arch: "Arch",
  mep: "MEP",
  dwg: "DWG",
  pdf: "PDF",
  qc: "QC",
};
const LONG: Record<SheetKey, string> = {
  pc: "PC Alignment",
  arch: "Architecture",
  mep: "MEP",
  dwg: "DWG",
  pdf: "PDF",
  qc: "QC",
};

const PAGE = 150;
const STATUS_ORDER = [
  "Awaiting Data",
  "In Production",
  "Production Done",
  "Overdue",
  "Completed",
  "Delivered",
  "On Hold",
  "Cancelled",
  "Archived",
];

function splitPeople(v?: string) {
  return (v || "")
    .split(/[,/]/)
    .map((x) => x.trim())
    .filter((x) => x && x !== "—");
}

// "PC Align, QC entries missing" -> "Entries missing"; others as they are.
function issueKind(i: string) {
  if (/entries missing$/.test(i)) return "Entries missing";
  if (/^Not updated/.test(i)) return "Not updated in 14+ days";
  return i;
}

// Production Tracker "Production Done" and Projects page "Completed" mean the
// same thing; only show the second status when the two really differ.
function statusesDisagree(a?: string, b?: string) {
  if (!a || !b || a === b) return false;
  const done = ["production done", "completed", "delivered"];
  return !(done.includes(a.toLowerCase()) && done.includes(b.toLowerCase()));
}

function projNum(no: string) {
  const [a, b] = no.split("-");
  return (parseInt(a, 10) || 0) * 1000 + (parseInt(b || "0", 10) || 0);
}

function dateNum(d?: string) {
  if (!d) return 0;
  const t = Date.parse(d);
  return isNaN(t) ? 0 : t;
}

const SOURCE_LABEL: Record<string, string> = {
  active: "Production Tracker",
  archive: "Production Tracker archive",
  projects: "Projects page only",
};

function fmtDate(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? iso + "T00:00:00" : iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function ago(iso: string | undefined | null, now: number) {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (isNaN(t)) return "";
  const mins = Math.round((now - t) / 60000);
  if (mins < 60) return mins <= 1 ? "just now" : `${mins} min ago`;
  const days = Math.floor((now - t) / 86400000);
  const sameDay = new Date(t).toDateString() === new Date(now).toDateString();
  if (sameDay) return "today";
  if (days <= 1) return "yesterday";
  return `${days} days ago`;
}

const hrs = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const num = (n: number) => n.toLocaleString("en-US");

function StatusPill({ status }: { status?: string }) {
  const s = (status || "").toLowerCase();
  const style =
    s === "in production"
      ? "bg-[var(--accent)]/15 text-[var(--accent)]"
      : s === "production done" || s === "delivered"
        ? "bg-[var(--green)]/15 text-[var(--green)]"
        : s === "awaiting data"
          ? "bg-[var(--amber)]/15 text-[var(--amber)]"
          : "bg-[var(--surface-2)] text-[var(--muted)]";
  return (
    <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs ${style}`}>
      {status || "—"}
    </span>
  );
}

function SheetChips({ sheets, known = true }: { sheets: SheetView[]; known?: boolean }) {
  return (
    <div className="flex gap-1">
      {sheets.map((s) => {
        const cls =
          s.state === "ok" || s.state === "extra"
            ? "border-[var(--green)]/45 bg-[var(--green)]/10 text-[var(--green)]"
            : s.state === "miss"
              ? "border-[var(--red)]/55 bg-[var(--red)]/10 text-[var(--red)]"
              : "border-[var(--border)] text-[var(--faint)] opacity-50";
        const sub =
          s.state === "ok" || s.state === "extra"
            ? `${hrs(s.hours)} h`
            : s.state === "miss"
              ? "empty"
              : known
                ? "not needed"
                : "no hours";
        const tip =
          `${LONG[s.key]}: ` +
          (s.hours > 0 ? `${hrs(s.hours)} h logged` : "no hours logged") +
          (s.lastEntry ? `, last entry ${fmtDate(s.lastEntry)}` : "") +
          (s.why
            ? `\nNeeded because: ${s.why}`
            : known
              ? "\nNot needed for this project per Tijori"
              : "\nNo team on record in Tijori, so this sheet isn't judged");
        return (
          <span
            key={s.key}
            title={tip}
            className={`w-[62px] rounded-[5px] border py-1 text-center text-[11px] leading-tight ${cls}`}
          >
            {LABEL[s.key]}
            <span className="block text-[10.5px]">{sub}</span>
          </span>
        );
      })}
    </div>
  );
}

function teamLine(p: ProjectView) {
  if (!p.teamKnown) {
    return (
      <div className="text-xs leading-relaxed text-[var(--faint)]">
        Not in the Production Tracker
        <div>{SOURCE_LABEL[p.source]}</div>
      </div>
    );
  }
  const a = p.team.arch ? `Arch ${p.team.arch}` : "Arch —";
  const m = p.team.mep ? `MEP ${p.team.mep}` : "MEP —";
  return (
    <div className="text-xs leading-relaxed text-[var(--muted)]">
      <div className="max-w-[230px] truncate" title={`${a} · ${m}`}>
        {a} · {m}
      </div>
      <div className="text-[var(--faint)]">QC {p.team.qc || "—"}</div>
    </div>
  );
}

function Details({ p }: { p: ProjectView }) {
  const shown = p.sheets.filter((s) => s.hours > 0 || s.state === "miss");
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {shown.map((s) => (
        <div key={s.key} className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3">
          <div className="mb-1.5 flex justify-between text-xs font-semibold">
            {LONG[s.key]}
            {s.hours > 0 ? (
              <span className="num text-[var(--green)]">{hrs(s.hours)} h</span>
            ) : (
              <span className="text-[var(--red)]">empty</span>
            )}
          </div>
          {s.hours > 0 ? (
            <>
              {Object.entries(s.people)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 8)
                .map(([who, h]) => (
                  <div key={who} className="flex justify-between text-xs text-[var(--muted)]">
                    <span className="truncate pr-2">{who}</span>
                    <span className="num">{hrs(h)}</span>
                  </div>
                ))}
              {Object.keys(s.people).length > 8 && (
                <div className="text-xs text-[var(--faint)]">
                  +{Object.keys(s.people).length - 8} more people
                </div>
              )}
              <div className="mt-1.5 text-[11.5px] text-[var(--faint)]">
                Last entry {fmtDate(s.lastEntry)} · {s.daysLogged} day{s.daysLogged === 1 ? "" : "s"} logged
              </div>
            </>
          ) : (
            <p className="text-xs text-[var(--muted)]">
              {s.why ? `${s.why}, but no hours are logged.` : "No hours logged."}
            </p>
          )}
        </div>
      ))}

      <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 text-xs text-[var(--muted)]">
        <div className="mb-1.5 text-xs font-semibold text-[var(--text)]">From Tijori</div>
        <div className="flex justify-between">
          <span>Approx. area</span>
          <span className="num">{p.tijoriArea || "—"}</span>
        </div>
        {p.category && (
          <div className="flex justify-between">
            <span>Category</span>
            <span>{p.category}</span>
          </div>
        )}
        {(p.target || p.deliveredOn) && (
          <div className="flex justify-between">
            <span>Target / delivered</span>
            <span className="num">
              {p.target || "—"} / {p.deliveredOn || "—"}
            </span>
          </div>
        )}
        {p.deliverables && p.deliverables.length > 0 && (
          <div className="mt-1.5">Deliverables: {p.deliverables.join(", ")}</div>
        )}
        {p.deliverablesNotes && p.deliverablesNotes !== "—" && (
          <div className="mt-1.5 line-clamp-4" title={p.deliverablesNotes}>
            Notes: {p.deliverablesNotes}
          </div>
        )}
        {!p.deliverables?.length && (!p.deliverablesNotes || p.deliverablesNotes === "—") && (
          <div className="mt-1.5 text-[var(--faint)]">No deliverables recorded in Tijori.</div>
        )}
      </div>

      {p.tracker && (
        <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 text-xs text-[var(--muted)]">
          <div className="mb-1.5 text-xs font-semibold text-[var(--text)]">Tracker file</div>
          <div className="truncate" title={p.tracker.file}>{p.tracker.file}</div>
          {p.tracker.modifiedBy && (
            <div className="flex justify-between">
              <span>Last saved by</span>
              <span>{p.tracker.modifiedBy}</span>
            </div>
          )}
          {p.tracker.tier && <div>MEP tier: {p.tracker.tier}</div>}
          {p.tracker.others > 0 && (
            <div className="text-[var(--amber)]">
              {p.tracker.others} other tracker file{p.tracker.others > 1 ? "s" : ""} found for this
              project; showing the latest.
            </div>
          )}
          {p.tracker.shared && (
            <div className="text-[var(--muted)]">One tracker file covers all sub-projects of #{p.parent}.</div>
          )}
          {p.tracker.error && <div className="text-[var(--red)]">Could not read: {p.tracker.error}</div>}
          <a
            href={p.tracker.path + "?web=1"}
            target="_blank"
            rel="noreferrer"
            className="mt-1.5 inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
          >
            Open in Teams <ExternalLink size={12} />
          </a>
        </div>
      )}
    </div>
  );
}

export default function TimeTrackingPage() {
  const router = useRouter();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("All");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [source, setSource] = useState<"all" | "active" | "archive" | "projects">("all");
  const [client, setClient] = useState("");
  const [person, setPerson] = useState("");
  const [issue, setIssue] = useState("");
  const [updated, setUpdated] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("added");
  const [search, setSearch] = useState("");
  const [more, setMore] = useState({ key: "", n: PAGE });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [groupOpen, setGroupOpen] = useState<Record<string, boolean>>({});
  const [showUnmatched, setShowUnmatched] = useState(false);

  const load = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      router.push("/login");
      return;
    }
    try {
      const res = await fetch("/api/timetracking", {
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: "no-store",
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `Error ${res.status}`);
      setData(body);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load time tracking");
    }
  }, [router]);

  useEffect(() => {
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, [load]);

  // Any filter change starts the list from the top again.
  const filterKey = [status, onlyIssues, source, client, person, issue, updated, category, sort, search].join("|");
  const limit = more.key === filterKey ? more.n : PAGE;

  const now = data ? new Date(data.now).getTime() : 0;
  const projects = useMemo(() => data?.projects || [], [data]);

  // Options for the dropdowns, from the data itself.
  const options = useMemo(() => {
    const clients = new Set<string>();
    const people = new Set<string>();
    const categories = new Set<string>();
    const issues = new Set<string>();
    for (const p of projects) {
      if (p.client) clients.add(p.client);
      if (p.category) categories.add(p.category);
      for (const v of [p.team.arch, p.team.mep, p.team.qc, p.team.pm]) {
        for (const n of splitPeople(v)) people.add(n);
      }
      for (const i of p.issues) issues.add(issueKind(i));
    }
    const sorted = (x: Set<string>) => [...x].sort((a, b) => a.localeCompare(b));
    return { clients: sorted(clients), people: sorted(people), categories: sorted(categories), issues: sorted(issues) };
  }, [projects]);

  // Everything except the status chip, so each chip can show its own count.
  const matchesExceptStatus = useCallback(
    (p: ProjectView) => {
      if (onlyIssues && p.issues.length === 0) return false;
      if (source !== "all" && p.source !== source) return false;
      if (client && p.client !== client) return false;
      if (category && p.category !== category) return false;
      if (person) {
        const all = [p.team.arch, p.team.mep, p.team.qc, p.team.pm].flatMap(splitPeople);
        if (!all.includes(person)) return false;
      }
      if (issue && !p.issues.some((i) => issueKind(i) === issue)) return false;
      if (updated) {
        const m = p.tracker?.modified ? (now - new Date(p.tracker.modified).getTime()) / 86400000 : null;
        if (updated === "none" && p.tracker) return false;
        if (updated === "7" && (m === null || m > 7)) return false;
        if (updated === "30" && (m === null || m > 30)) return false;
        if (updated === "older" && (m === null || m <= 30)) return false;
      }
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return [p.no, p.name, p.client, p.category, p.team.arch, p.team.mep, p.team.qc, p.team.pm, p.tracker?.file]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    },
    [onlyIssues, source, client, category, person, issue, updated, search, now]
  );

  const matches = useCallback(
    (p: ProjectView) => (status === "All" || p.status === status) && matchesExceptStatus(p),
    [status, matchesExceptStatus]
  );

  const statusChips = useMemo(() => {
    const c: Record<string, number> = {};
    let all = 0;
    for (const p of projects) {
      if (!matchesExceptStatus(p)) continue;
      all++;
      const k = p.status || "—";
      c[k] = (c[k] || 0) + 1;
    }
    const keys = Object.keys(c).sort((a, b) => {
      const ia = STATUS_ORDER.indexOf(a), ib = STATUS_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    });
    return { all, list: keys.map((k) => [k, c[k]] as const) };
  }, [projects, matchesExceptStatus]);

  const shown = useMemo(() => projects.filter(matches), [projects, matches]);

  const kpi = useMemo(
    () => ({
      total: shown.length,
      complete: shown.filter((p) => p.complete).length,
      missing: shown.filter((p) => p.evaluated && p.sheets.some((s) => s.state === "miss")).length,
      area: shown.filter((p) => p.issues.includes("Area SF missing")).length,
      noTracker: shown.filter((p) => p.issues.includes("Tracker missing")).length,
      hours: shown.reduce((a, p) => a + p.totalHours, 0),
    }),
    [shown]
  );

  const sortKey = useCallback(
    (p: ProjectView): number => {
      switch (sort) {
        case "no":
          return -projNum(p.no);
        case "updated":
          return -(p.tracker?.modified ? new Date(p.tracker.modified).getTime() : 0);
        case "hours":
          return -p.totalHours;
        case "area":
          return -(p.tracker?.areaSf || 0);
        case "issues":
          return -p.issues.length;
        case "added":
        default:
          return -(dateNum(p.added) || projNum(p.no) / 1e6);
      }
    },
    [sort]
  );

  // Parents with their sub-projects (769 → 769-1, 769-2 …).
  const groups = useMemo(() => {
    const byNo = new Map(projects.map((p) => [p.no, p]));
    const kids = new Map<string, ProjectView[]>();
    const top: ProjectView[] = [];
    for (const p of projects) {
      if (p.parent && byNo.has(p.parent)) {
        const list = kids.get(p.parent) || [];
        list.push(p);
        kids.set(p.parent, list);
      } else top.push(p);
    }
    const subNum = (no: string) => parseInt(no.split("-")[1] || "0", 10);
    for (const list of kids.values()) list.sort((a, b) => subNum(a.no) - subNum(b.no));
    return top.map((p) => ({ p, kids: kids.get(p.no) || [] }));
  }, [projects]);

  const filtering =
    status !== "All" || onlyIssues || source !== "all" || !!client || !!person || !!issue || !!updated || !!category || search.trim() !== "";

  const visibleAll = groups
    .map(({ p, kids }) => {
      const shownKids = kids.filter(matches);
      const selfMatch = matches(p);
      if (!selfMatch && shownKids.length === 0) return null;
      // A group sorts by its best member.
      const key = Math.min(sortKey(p), ...shownKids.map(sortKey));
      return { p, kids, shownKids: filtering ? shownKids : kids, key };
    })
    .filter(Boolean) as { p: ProjectView; kids: ProjectView[]; shownKids: ProjectView[]; key: number }[];
  visibleAll.sort((a, b) => a.key - b.key || projNum(b.p.no) - projNum(a.p.no));
  const visible = visibleAll.slice(0, limit);

  function clearFilters() {
    setStatus("All");
    setOnlyIssues(false);
    setSource("all");
    setClient("");
    setPerson("");
    setIssue("");
    setUpdated("");
    setCategory("");
    setSearch("");
  }

  function Row({ p, child }: { p: ProjectView; child?: boolean }) {
    const isOpen = !!open[p.no];
    const t = p.tracker;
    const waiting = !p.evaluated;
    return (
      <>
        <tr
          onClick={() => setOpen((o) => ({ ...o, [p.no]: !o[p.no] }))}
          className={`cursor-pointer border-b border-[var(--border)] hover:bg-[var(--surface-2)] ${
            child ? "bg-[var(--bg)]/40" : ""
          }`}
        >
          <td className={`num whitespace-nowrap px-3 py-2.5 font-semibold ${child ? "pl-7" : ""}`}>
            {child ? p.no : `#${p.no}`}
          </td>
          <td className="px-3 py-2.5">
            <div className="flex items-center gap-1.5">
              {isOpen ? (
                <ChevronDown size={14} className="shrink-0 text-[var(--faint)]" />
              ) : (
                <ChevronRight size={14} className="shrink-0 text-[var(--faint)]" />
              )}
              <span className="max-w-[260px] truncate" title={p.name}>
                {p.name}
              </span>
            </div>
            <div className="pl-5 text-xs text-[var(--muted)]">
              {[!child ? p.client : null, p.added ? `added ${p.added}` : null].filter(Boolean).join(" · ")}
            </div>
          </td>
          <td className="px-3 py-2.5">
            <StatusPill status={p.status} />
            {statusesDisagree(p.status, p.projectStatus) && (
              <div className="mt-1 text-[11px] text-[var(--faint)]">Projects page: {p.projectStatus}</div>
            )}
          </td>
          <td className="px-3 py-2.5">{teamLine(p)}</td>
          <td className="whitespace-nowrap px-3 py-2.5">
            {t ? (
              <>
                <div className={`num ${p.stale ? "text-[var(--amber)]" : ""}`}>{fmtDate(t.modified)}</div>
                <div className="text-xs text-[var(--muted)]">{ago(t.modified, now)}</div>
              </>
            ) : waiting ? (
              <span className="text-xs text-[var(--muted)]">No tracker yet</span>
            ) : p.pendingRead ? (
              <span className="text-xs text-[var(--muted)]">Reading trackers…</span>
            ) : (
              <span className="text-xs text-[var(--red)]">No tracker found</span>
            )}
          </td>
          <td className="whitespace-nowrap px-3 py-2.5 text-right">
            {t?.areaSf ? (
              <span className="num">{num(t.areaSf)}</span>
            ) : p.pendingRead ? (
              <span className="text-xs text-[var(--muted)]">—</span>
            ) : t || p.evaluated ? (
              <span
                className={`text-xs ${p.evaluated ? "text-[var(--red)]" : "text-[var(--muted)]"}`}
                title={p.tijoriArea ? `Tijori approx. area: ${p.tijoriArea}` : undefined}
              >
                missing
              </span>
            ) : (
              <span className="text-xs text-[var(--muted)]">—</span>
            )}
          </td>
          <td className="px-3 py-2.5">
            {t ? (
              <SheetChips sheets={p.sheets} known={p.teamKnown} />
            ) : (
              <span className="text-xs text-[var(--muted)]">
                {waiting
                  ? "Tracker expected once production starts"
                  : p.pendingRead
                    ? "SyncHub is still reading tracker files"
                    : "Searched Teams, archived Teams and OneDrive"}
              </span>
            )}
          </td>
          <td className="num whitespace-nowrap px-3 py-2.5 text-right">
            {p.totalHours > 0 ? num(Math.round(p.totalHours)) : <span className="text-[var(--muted)]">—</span>}
          </td>
          <td className="px-3 py-2.5 text-xs">
            {p.issues.length ? (
              <div className="space-y-0.5 text-[var(--red)]">
                {p.issues.map((i) => (
                  <div key={i}>{i}</div>
                ))}
              </div>
            ) : p.complete ? (
              <span className="text-[var(--green)]">Complete</span>
            ) : (
              <span className="text-[var(--muted)]">{waiting ? "Waiting" : ""}</span>
            )}
          </td>
        </tr>
        {isOpen && (
          <tr className="border-b border-[var(--border)] bg-[var(--bg)]">
            <td colSpan={9} className="px-5 py-4">
              <Details p={p} />
            </td>
          </tr>
        )}
      </>
    );
  }

  function GroupRow({ p, kids, shownKids }: { p: ProjectView; kids: ProjectView[]; shownKids: ProjectView[] }) {
    const isOpen = filtering || !!groupOpen[p.no];
    const all = [p, ...kids];
    const done = kids.filter((k) => k.complete).length;
    const evaluated = kids.filter((k) => k.evaluated).length;
    const gaps = kids.filter((k) => k.issues.length).length;
    const mh = all.reduce((a, k) => a + k.totalHours, 0);
    const area = all.reduce((a, k) => a + (k.tracker?.areaSf || 0), 0);
    const latest = all
      .map((k) => k.tracker?.modified)
      .filter(Boolean)
      .sort()
      .pop();
    return (
      <>
        <tr
          onClick={() => setGroupOpen((g) => ({ ...g, [p.no]: !g[p.no] }))}
          className="cursor-pointer border-b border-[var(--border)] hover:bg-[var(--surface-2)]"
        >
          <td className="num px-3 py-2.5 font-semibold">#{p.no}</td>
          <td className="px-3 py-2.5">
            <div className="flex items-center gap-1.5">
              {isOpen ? (
                <ChevronDown size={14} className="text-[var(--faint)]" />
              ) : (
                <ChevronRight size={14} className="text-[var(--faint)]" />
              )}
              <span className="max-w-[260px] truncate">{p.name}</span>
              <span className="whitespace-nowrap text-xs text-[var(--muted)]">· {kids.length} sub-projects</span>
            </div>
            <div className="pl-5 text-xs text-[var(--muted)]">{p.client}</div>
          </td>
          <td className="px-3 py-2.5">
            <StatusPill status={p.status} />
          </td>
          <td className="px-3 py-2.5">{teamLine(p)}</td>
          <td className="whitespace-nowrap px-3 py-2.5">
            {latest ? (
              <>
                <div className="num">{fmtDate(latest)}</div>
                <div className="text-xs text-[var(--muted)]">{ago(latest, now)}</div>
              </>
            ) : (
              <span className="text-xs text-[var(--muted)]">—</span>
            )}
          </td>
          <td className="num px-3 py-2.5 text-right">{area ? num(area) : "—"}</td>
          <td className="px-3 py-2.5 text-xs text-[var(--muted)]">
            {done} of {evaluated} sub-project trackers complete
          </td>
          <td className="num px-3 py-2.5 text-right">{mh ? num(Math.round(mh)) : "—"}</td>
          <td className="px-3 py-2.5 text-xs">
            {gaps ? (
              <span className="text-[var(--red)]">
                {gaps} sub-project{gaps > 1 ? "s" : ""} with gaps
              </span>
            ) : (
              <span className="text-[var(--green)]">Complete</span>
            )}
          </td>
        </tr>
        {isOpen && (
          <>
            {(p.tracker || matches(p)) && p.tracker && <Row p={p} child />}
            {shownKids.map((k) => (
              <Row key={k.no} p={k} child />
            ))}
          </>
        )}
      </>
    );
  }

  const noData = data && projects.length === 0;

  return (
    <main className="min-h-screen bg-[var(--bg)] px-4 py-6 text-[var(--text)] md:px-8">
      <div className="mb-8 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-wide">Time Tracking</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Every Tijori project, with its Production Tracker team and status, checked against its time tracker in Teams.
            {data?.trackersUpdatedAt && ` Trackers last read ${ago(data.trackersUpdatedAt, now)}`}
            {data?.tijoriUpdatedAt && `, Tijori ${ago(data.tijoriUpdatedAt, now)}.`}
          </p>
        </div>
        <HeaderActions />
      </div>

      <div className="mb-8">
        <Navbar />
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-4 py-3 text-sm text-[var(--red)]">
          {error}
        </div>
      )}

      {!data && !error && <div className="text-sm text-[var(--muted)]">Loading…</div>}

      {noData && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-sm text-[var(--muted)]">
          <p className="mb-1 font-medium text-[var(--text)]">No time tracking data yet.</p>
          <p>
            SyncHub fills this page. Install SyncHub 0.3 or later and keep Tijori and Teams signed in. The first
            full read of all trackers takes a few sync rounds.
          </p>
        </div>
      )}

      {data && projects.length > 0 && (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
            <Card title="Projects shown" value={kpi.total} accent="blue" hint={`${num(Math.round(kpi.hours))} man-hours logged`} />
            <Card title="Trackers complete" value={kpi.complete} accent="green" />
            <Card title="Entries missing" value={kpi.missing} accent="red" />
            <Card title="Area SF missing" value={kpi.area} accent="amber" />
            <Card title="No tracker found" value={kpi.noTracker} accent="neutral" />
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            {[["All", statusChips.all] as const, ...statusChips.list].map(([k, n]) => (
              <button
                key={k}
                onClick={() => setStatus(k)}
                className={`rounded-full border px-3 py-1.5 text-sm ${
                  status === k
                    ? "border-[var(--accent)] text-[var(--text)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                {k}
                <span className="num ml-1.5 text-[var(--faint)]">{n}</span>
              </button>
            ))}
            <button
              onClick={() => setOnlyIssues((v) => !v)}
              aria-pressed={onlyIssues}
              className={`rounded-full border px-3 py-1.5 text-sm ${
                onlyIssues
                  ? "border-[var(--red)] bg-[var(--red)]/10 text-[var(--red)]"
                  : "border-[var(--red)]/40 bg-[var(--surface)] text-[var(--red)]"
              }`}
            >
              Only with issues
            </button>
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search project, client, person"
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]/50 w-full md:w-64"
            />
            <select value={source} onChange={(e) => setSource(e.target.value as typeof source)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]/50" aria-label="Where the project is in Tijori">
              <option value="all">All Tijori projects</option>
              <option value="active">Production Tracker (active)</option>
              <option value="archive">Production Tracker archive</option>
              <option value="projects">Not in Production Tracker</option>
            </select>
            <select value={client} onChange={(e) => setClient(e.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]/50 max-w-[200px]" aria-label="Client">
              <option value="">All clients</option>
              {options.clients.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select value={person} onChange={(e) => setPerson(e.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]/50 max-w-[180px]" aria-label="Team member">
              <option value="">Anyone on the team</option>
              {options.people.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select value={issue} onChange={(e) => setIssue(e.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]/50" aria-label="Issue">
              <option value="">Any issue</option>
              {options.issues.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select value={updated} onChange={(e) => setUpdated(e.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]/50" aria-label="Tracker last updated">
              <option value="">Tracker updated: any time</option>
              <option value="7">Updated in the last 7 days</option>
              <option value="30">Updated in the last 30 days</option>
              <option value="older">Not updated for 30+ days</option>
              <option value="none">No tracker</option>
            </select>
            {options.categories.length > 0 && (
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]/50 max-w-[170px]" aria-label="Category">
                <option value="">All categories</option>
                {options.categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            )}
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]/50 ml-auto" aria-label="Sort">
              <option value="added">Sort: newest added</option>
              <option value="no">Sort: project number</option>
              <option value="updated">Sort: tracker updated</option>
              <option value="hours">Sort: most man-hours</option>
              <option value="area">Sort: largest area</option>
              <option value="issues">Sort: most issues</option>
            </select>
            {filtering && (
              <button onClick={clearFilters} className="px-2 py-2 text-sm text-[var(--accent)] hover:underline">
                Clear filters
              </button>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            <table className="w-full min-w-[1360px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[11.5px] font-medium text-[var(--faint)]">
                  <th className="w-[88px] px-3 py-2.5 font-medium">Proj #</th>
                  <th className="px-3 py-2.5 font-medium">Project</th>
                  <th className="px-3 py-2.5 font-medium">Tijori status</th>
                  <th className="px-3 py-2.5 font-medium">Team (Tijori)</th>
                  <th className="px-3 py-2.5 font-medium">Tracker updated</th>
                  <th className="px-3 py-2.5 text-right font-medium">Area SF</th>
                  <th className="px-3 py-2.5 font-medium">Sheets</th>
                  <th className="px-3 py-2.5 text-right font-medium">Total MH</th>
                  <th className="min-w-[200px] px-3 py-2.5 font-medium">Issues</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(({ p, kids, shownKids }) =>
                  kids.length ? (
                    <GroupRow key={p.no} p={p} kids={kids} shownKids={shownKids} />
                  ) : (
                    <Row key={p.no} p={p} />
                  )
                )}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-sm text-[var(--muted)]">
                      No projects match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {visibleAll.length > visible.length && (
            <div className="mt-3 flex items-center justify-center gap-3 text-sm text-[var(--muted)]">
              Showing {visible.length} of {visibleAll.length}
              <button
                onClick={() => setMore({ key: filterKey, n: limit + PAGE })}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[var(--text)] hover:bg-[var(--surface-2)]"
              >
                Show {Math.min(PAGE, visibleAll.length - visible.length)} more
              </button>
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-4 text-xs text-[var(--faint)]">
            <span>
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[var(--green)]" />
              Filled
            </span>
            <span>
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[var(--red)]" />
              Needed per Tijori team or deliverables, but empty
            </span>
            <span>
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[var(--faint)]" />
              Not needed for this project
            </span>
            <span>
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[var(--amber)]" />
              In Production but tracker not updated in 14+ days
            </span>
          </div>

          <div className="mt-4 text-xs text-[var(--faint)]">
            {data.trackerCount} tracker files read
            {data.scan?.pending ? `, ${data.scan.pending} still to read` : ""}
            {data.scan?.failed ? `, ${data.scan.failed} could not be read` : ""}.{" "}
            {data.unmatched.length > 0 && (
              <button onClick={() => setShowUnmatched((v) => !v)} className="text-[var(--accent)] hover:underline">
                {`${data.unmatched.length} tracker file${data.unmatched.length === 1 ? " isn't" : "s aren't"} in the Tijori Production Tracker`}
              </button>
            )}
          </div>
          {showUnmatched && (
            <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs text-[var(--muted)]">
              {data.unmatched.map((u) => (
                <Fragment key={u.path}>
                  <div className="flex justify-between gap-4 py-0.5">
                    <a href={u.path + "?web=1"} target="_blank" rel="noreferrer" className="truncate hover:underline">
                      {u.file} <span className="text-[var(--faint)]">· {u.site}</span>
                    </a>
                    <span className="num whitespace-nowrap">{fmtDate(u.modified)}</span>
                  </div>
                </Fragment>
              ))}
            </div>
          )}
        </>
      )}
    </main>
  );
}
