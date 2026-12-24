"use client";

import SubTabs, { TEAMS_TABS } from "@/components/ui/SubTabs";
import { getSnapshot, subscribeUpdates, useSnapshotUpdates } from "@/lib/use-snapshot";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, ExternalLink, FileSpreadsheet, Send } from "lucide-react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { authFetch } from "@/lib/auth-fetch";
import { SyncProgressBar } from "@/components/SyncHubStatus";
import { PageShell } from "@/components/ui/Page";
import { Chip, ChipRow, SearchBox, fieldClass } from "@/components/ui/Controls";
import Name from "@/components/ui/Name";
import Card from "@/components/ui/Card";
import CreateTeamPanel, { ManualStart, TeamJobLine, TeamJobReport, startChannelPlan, startPlan, type PanelPlan } from "./CreateTeamPanel";
import type { TeamJobView } from "@/lib/teams-create-defaults";

type SheetKey = "pc" | "arch" | "mep" | "dwg" | "pdf" | "qc";
type SheetView = {
  key: SheetKey;
  state: "ok" | "miss" | "na" | "extra" | "absent";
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
    teamState?: "active" | "archived" | "onedrive" | "unknown";
  } | null;
  sheets: SheetView[];
  totalHours: number;
  lastEntry?: string | null;
  evaluated: boolean;
  pendingRead?: boolean;
  issues: string[];
  stale: boolean;
  complete: boolean;
  teamState?: "active" | "archived" | "none" | "unknown";
  teamName?: string;
};
type Payload = {
  tijoriUpdatedAt?: string;
  trackersUpdatedAt?: string;
  lastScanAt?: string;
  scan?: { found?: number; read?: number; failed?: number; pending?: number };
  trackerCount: number;
  teamsReadAt?: string;
  activeTeamNames?: string[];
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

type Source = "all" | "active" | "archive" | "projects" | "team-active" | "team-archived" | "team-none" | "onedrive";
const SOURCE_FILTER_LABEL: Record<Source, string> = {
  all: "All Tijori projects",
  active: "Production Tracker (active)",
  archive: "Production Tracker archive",
  projects: "Not in Production Tracker",
  "team-active": "Active team in Teams",
  "team-archived": "Archived team in Teams",
  "team-none": "Team not created yet",
  onedrive: "Tracker in OneDrive",
};
const TEAM_STATE_LABEL: Record<string, string> = {
  active: "Active team",
  archived: "Archived team",
  onedrive: "OneDrive",
  unknown: "Not checked yet",
};
const UPDATED_LABEL: Record<string, string> = {
  "7": "Updated in the last 7 days",
  "30": "Updated in the last 30 days",
  older: "Not updated for 30+ days",
  none: "No tracker",
};
const SORT_LABEL: Record<string, string> = {
  added: "Newest added",
  no: "Project number",
  updated: "Tracker updated",
  hours: "Most man-hours",
  area: "Largest area",
  issues: "Most issues",
};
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
  if (/^Tijori still says/.test(i)) return "Tijori status out of date";
  return i;
}

// Production Tracker "Production Done" and Projects page "Completed" mean the
// same thing; only show the second status when the two really differ.
function statusesDisagree(a?: string, b?: string) {
  if (!a || !b || a === b) return false;
  const done = ["production done", "completed", "delivered"];
  return !(done.includes(a.toLowerCase()) && done.includes(b.toLowerCase()));
}

// One tracker file can cover several sub-projects (e.g. 729-1 and 729-2):
// count each file's hours and area once, never per project.
function onceByFile(list: ProjectView[]) {
  const seen = new Set<string>();
  return list.filter((p) => {
    if (!p.tracker) return false;
    if (seen.has(p.tracker.path)) return false;
    seen.add(p.tracker.path);
    return true;
  });
}

function hoursOnce(list: ProjectView[]) {
  return onceByFile(list).reduce((a, p) => a + p.totalHours, 0);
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

function SheetChips({ sheets, known = true, fluid }: { sheets: SheetView[]; known?: boolean; fluid?: boolean }) {
  return (
    <div className={fluid ? "grid grid-cols-6 gap-1" : "flex gap-1"}>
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
              : s.state === "absent"
                ? "no sheet"
                : known
                ? "not needed"
                : "no hours";
        const tip =
          `${LONG[s.key]}: ` +
          (s.hours > 0 ? `${hrs(s.hours)} h logged` : "no hours logged") +
          (s.lastEntry ? `, last entry ${fmtDate(s.lastEntry)}` : "") +
          (s.state === "absent"
            ? "\nThis tracker has no such sheet (older template), so it isn't counted as missing"
            : s.why
            ? `\nNeeded because: ${s.why}`
            : known
              ? "\nNot needed for this project per Tijori"
              : "\nNo team on record in Tijori, so this sheet isn't judged");
        return (
          <span
            key={s.key}
            title={tip}
            className={`${fluid ? "min-w-0" : "w-[62px]"} rounded-[5px] border py-1 text-center text-[11px] leading-tight ${cls}`}
          >
            {LABEL[s.key]}
            <span className="block truncate px-0.5 text-[10.5px]">{sub}</span>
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
      <div className="name-2 max-w-[260px]" title={`${a} · ${m}`}>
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
  // Several statuses can be picked at once (e.g. In Production + Production Done).
  // Empty = all statuses.
  const [statuses, setStatuses] = useState<string[]>([]);
  const toggleStatus = (k: string) =>
    setStatuses((cur) => (k === "All" ? [] : cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [source, setSource] = useState<Source>("all");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  // "Share report on Teams": the post is queued here and typed into Teams by
  // SyncHub through your own signed-in browser.
  const [teamsOpen, setTeamsOpen] = useState(false);
  const [teamsBusy, setTeamsBusy] = useState(false);
  const [teamsError, setTeamsError] = useState<string | null>(null);
  const [teamsJob, setTeamsJob] = useState<TeamsJobView | null>(null);
  const [teamsChannel, setTeamsChannel] = useState<{ team: string; channel: string } | null>(null);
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
  // "Create team": which project's panel is open, the plans being edited
  // (kept here so edits survive the page's refreshes), and the requests.
  const [createFor, setCreateFor] = useState<string | null>(null);
  // Made by hand: "Create team" / "Add channel" at the top (any team), and
  // "Add channel" on a linked team. ask: the small form for the name first.
  const [manualAsk, setManualAsk] = useState<{ kind: "team" | "channel"; p?: ProjectView } | null>(null);
  const [manualPlan, setManualPlan] = useState<PanelPlan | null>(null);
  const [manualConfirm, setManualConfirm] = useState(false);
  const [teamPlans, setTeamPlans] = useState<Record<string, PanelPlan>>({});
  const [teamConfirm, setTeamConfirm] = useState<string | null>(null);
  const [teamJobs, setTeamJobs] = useState<(TeamJobView & { log?: string[] })[]>([]);
  const [showUnmatched, setShowUnmatched] = useState(false);
  // Each project's IVION sites (live or not, what is waiting).
  const [ivion, setIvion] = useState<Record<string, IvSum[]>>({});

  // The saved Time Tracking result and each project's IVION summary, straight
  // from Supabase; reloaded only when SyncHub updates them (no timers).
  const load = useCallback(async () => {
    try {
      const body = await getSnapshot<Payload>("timetracking", "/api/timetracking");
      if (!body) {
        router.push("/login");
        return;
      }
      setData(body);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load time tracking");
    }
  }, [router]);
  const loadIvion = useCallback(async () => {
    const d = await getSnapshot<{ projects: Record<string, IvSum[]> }>("ivion-projects", "/api/ivion/projects").catch(() => null);
    if (d) setIvion(d.projects || {});
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      load();
      loadIvion();
    }, 0);
    return () => clearTimeout(t);
  }, [load, loadIvion]);
  useSnapshotUpdates(["timetracking"], load);
  useSnapshotUpdates(["ivion-projects"], loadIvion);

  // Links from the Dashboard and the IVION page:
  // ?project=NO shows that project, open; ?status=A,B picks statuses;
  // ?team=active|archived|none filters by the project's team; ?issues=1 shows trackers with gaps.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const no = q.get("project");
    const st = q.get("status");
    const team = q.get("team");
    const iss = q.get("issues");
    if (!no && !st && !team && !iss) return;
    const t = setTimeout(() => {
      if (no) {
        setSearch(no);
        setOpen((o) => ({ ...o, [no]: true }));
      }
      if (st) setStatuses(st.split(",").map((x) => x.trim()).filter(Boolean));
      if (team === "active" || team === "archived" || team === "none") setSource(`team-${team}`);
      if (iss === "1") setOnlyIssues(true);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // Any filter change starts the list from the top again.
  const filterKey = [statuses.join(","), onlyIssues, source, client, person, issue, updated, category, sort, search].join("|");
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

  // How many projects each team filter would show.
  const teamCounts = useMemo(() => {
    const c = { active: 0, archived: 0, none: 0 };
    for (const p of projects) if (p.teamState === "active" || p.teamState === "archived" || p.teamState === "none") c[p.teamState]++;
    return c;
  }, [projects]);

  // Everything except the status chip, so each chip can show its own count.
  const matchesExceptStatus = useCallback(
    (p: ProjectView) => {
      if (onlyIssues && p.issues.length === 0) return false;
      if (source === "team-active" || source === "team-archived" || source === "team-none") {
        // The project's own team (P-<number>-…) in Teams.
        const want = source === "team-active" ? "active" : source === "team-archived" ? "archived" : "none";
        if (p.teamState !== want) return false;
      } else if (source === "onedrive") {
        if (p.tracker?.teamState !== "onedrive") return false;
      } else if (source !== "all" && p.source !== source) return false;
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
    (p: ProjectView) => (statuses.length === 0 || statuses.includes(p.status || "—")) && matchesExceptStatus(p),
    [statuses, matchesExceptStatus]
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
      hours: hoursOnce(shown),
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
    statuses.length > 0 || onlyIssues || source !== "all" || !!client || !!person || !!issue || !!updated || !!category || search.trim() !== "";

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

  // The filters that are on, in words, for the report dialog and the file.
  const activeFilters: [string, string][] = [
    statuses.length ? ["Status", statuses.join(" + ")] : null,
    onlyIssues ? ["Only with issues", "Yes"] : null,
    source !== "all" ? ["Where", SOURCE_FILTER_LABEL[source]] : null,
    client ? ["Client", client] : null,
    person ? ["Team member", person] : null,
    issue ? ["Issue", issue] : null,
    updated ? ["Tracker updated", UPDATED_LABEL[updated]] : null,
    category ? ["Category", category] : null,
    search.trim() ? ["Search", search.trim()] : null,
  ].filter(Boolean) as [string, string][];

  // Rows for the report: every project the page shows, in the page's order.
  const reportRows = visibleAll.flatMap(({ p, kids, shownKids }) =>
    kids.length ? [...(matches(p) ? [p] : []), ...shownKids] : [p]
  );

  async function generateReport() {
    setReportBusy(true);
    setReportError(null);
    try {
      const { buildTimeTrackingReport } = await import("@/lib/timetracking-report");
      const blob = await buildTimeTrackingReport({
        rows: reportRows,
        filters: activeFilters,
        sort: SORT_LABEL[sort] || sort,
        teamStateLabel: TEAM_STATE_LABEL,
      });
      const day = new Date().toISOString().slice(0, 10);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Time Tracking report ${day}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setReportOpen(false);
    } catch (e) {
      setReportError(e instanceof Error ? e.message : "The report could not be created.");
    } finally {
      setReportBusy(false);
    }
  }

  const loadTeamsJob = useCallback(async () => {
    try {
      const res = await authFetch("/api/teams-post");
      if (res && res.ok) {
        const d = await res.json();
        setTeamsJob(d.job || null);
        setTeamsChannel(d.channel || null);
        return d.job as TeamsJobView | null;
      }
    } catch {
      // keep the last known state
    }
    return null;
  }, []);

  // The last post once, when the page opens (a stopped post shows its reason).
  useEffect(() => {
    const t = setTimeout(loadTeamsJob, 0);
    return () => clearTimeout(t);
  }, [loadTeamsJob]);

  // While a post is on its way, check on it every few seconds.
  const teamsPending = teamsJob?.status === "queued" || teamsJob?.status === "posting";
  useEffect(() => {
    if (!teamsOpen && !teamsPending) return;
    const first = setTimeout(loadTeamsJob, 0);
    // Told when SyncHub reports (Supabase Realtime); a slow check every
    // 2 minutes only in case that message is missed.
    const off = subscribeUpdates((n) => n.includes("teams-jobs") && loadTeamsJob());
    const t = teamsPending ? setInterval(() => document.visibilityState === "visible" && loadTeamsJob(), 120_000) : undefined;
    return () => {
      clearTimeout(first);
      clearInterval(t);
      off();
    };
  }, [teamsOpen, teamsPending, loadTeamsJob]);

  async function shareOnTeams() {
    setTeamsBusy(true);
    setTeamsError(null);
    try {
      const { buildTeamsPost } = await import("@/lib/timetracking-teams");
      const { posts } = buildTeamsPost({
        rows: reportRows,
        filters: activeFilters,
      });
      const res = await authFetch("/api/teams-post", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ posts }),
      });
      if (!res) throw new Error("Please sign in again.");
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "The post could not be queued.");
      await loadTeamsJob();
    } catch (e) {
      setTeamsError(e instanceof Error ? e.message : "The post could not be queued.");
    } finally {
      setTeamsBusy(false);
    }
  }

  const loadTeamJobs = useCallback(async () => {
    try {
      const res = await authFetch("/api/teams-create");
      if (res && res.ok) setTeamJobs((await res.json()).jobs || []);
    } catch {
      // keep the last known state
    }
  }, []);
  const teamJobsActive = teamJobs.some((j) => !["done", "failed"].includes(j.status));
  useEffect(() => {
    const first = setTimeout(loadTeamJobs, 0);
    // Told when SyncHub reports a step (Supabase Realtime). While a request
    // is open, a slow check every 2 minutes only in case a message is missed;
    // and when the page is shown again.
    const off = subscribeUpdates((n) => n.includes("teams-jobs") && loadTeamJobs());
    const t = teamJobsActive ? setInterval(() => document.visibilityState === "visible" && loadTeamJobs(), 120_000) : undefined;
    const onShow = () => document.visibilityState === "visible" && loadTeamJobs();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      off();
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [loadTeamJobs, teamJobsActive]);
  const jobFor = (no: string) => [...teamJobs].reverse().find((j) => j.no === no);

  // A sub-project (769-40) whose parent's team exists in Teams but whose own
  // tracker isn't there yet: its channel may not be made. ("517-1" with its
  // own team P-517-1-… is a project, not a sub-project.)
  const needsSubChannel = (p: ProjectView) => {
    if (!p.no.includes("-") || p.teamState !== "active" || !p.teamName) return false;
    const m = /^\s*P\s*-?\s*(\d+(?:-\d+(?=\s*-|\s*$))?)/i.exec(p.teamName);
    return !!m && m[1] !== p.no && !p.tracker && !p.pendingRead;
  };
  function openChannel(p: ProjectView) {
    setTeamPlans((m) => (m[p.no] ? m : { ...m, [p.no]: startChannelPlan({ ...p, teamName: p.teamName! }) }));
    setCreateFor(p.no);
    setOpen((o) => ({ ...o, [p.no]: true }));
  }

  function openCreate(p: ProjectView, kids: ProjectView[]) {
    setTeamPlans((m) => (m[p.no] ? m : { ...m, [p.no]: startPlan(p, kids) }));
    setCreateFor(p.no);
    if (kids.length) setGroupOpen((g) => ({ ...g, [p.no]: true }));
    else setOpen((o) => ({ ...o, [p.no]: true }));
  }

  // Under the status: "Team not created yet", the Create team button, and how
  // a request is going.
  // inBar: in a card's top bar, on the right (side by side, right-aligned).
  function TeamCell({ p, kids, child, inBar }: { p: ProjectView; kids: ProjectView[]; child?: boolean; inBar?: boolean }) {
    const job = jobFor(p.no);
    const busy = job && !["done", "failed"].includes(job.status);
    const box = inBar ? "flex flex-wrap items-center justify-end gap-2" : "mt-1.5 flex flex-wrap items-center gap-2";
    if (needsSubChannel(p)) {
      return (
        <div className={box}>
          {!busy && !(job && job.status === "done") && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                openChannel(p);
              }}
              title={`No tracker yet. Add this sub-project's private channel in ${p.teamName}`}
              className="rounded-md border border-[var(--accent)]/50 px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/10"
            >
              Add channel
            </button>
          )}
          {job && <TeamJobLine job={job} />}
        </div>
      );
    }
    if (p.teamState === "active" && p.teamName && !busy) {
      return (
        <div className={box}>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setManualAsk({ kind: "channel", p });
            }}
            title={`Add a channel by hand in ${p.teamName}`}
            className="rounded-md border border-[var(--border)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)] hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
          >
            Add channel
          </button>
          {job && <TeamJobLine job={job} />}
        </div>
      );
    }
    if ((p.teamState !== "none" || child) && !job) return null;
    return (
      <div className={box}>
        {p.teamState === "none" && !(job && job.status === "done") && (
          <span className={inBar ? "hidden sm:inline-flex" : "inline-flex"}>
            <NoTeamTag />
          </span>
        )}
        {p.teamState === "none" && !busy && !(job && job.status === "done") && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              openCreate(p, kids);
            }}
            className="rounded-md border border-[var(--accent)]/50 px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/10"
          >
            Create team
          </button>
        )}
        {job && <TeamJobLine job={job} />}
      </div>
    );
  }

  // The panel (while choosing) or the report (once requested), shown when the
  // project is opened.
  function TeamArea({ p, kids, layout }: { p: ProjectView; kids: ProjectView[]; layout: "desktop" | "mobile" }) {
    const job = jobFor(p.no);
    const plan = teamPlans[p.no];
    if (createFor === p.no && plan) {
      return (
        <CreateTeamPanel
          layout={layout}
          plan={plan}
          onPlan={(np) => setTeamPlans((m) => ({ ...m, [p.no]: np }))}
          subsCount={kids.length}
          confirm={teamConfirm === p.no}
          onConfirm={(o) => setTeamConfirm(o ? p.no : null)}
          onClose={() => setCreateFor(null)}
          onQueued={(j) => {
            setTeamJobs((list) => [...list, j]);
            setCreateFor(null);
            setTeamConfirm(null);
            loadTeamJobs();
          }}
        />
      );
    }
    return job ? <TeamJobReport job={job} /> : null;
  }

  function clearFilters() {
    setStatuses([]);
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
              <Name text={p.name} className="max-w-[300px]" />
            </div>
            <div className="pl-5 text-xs text-[var(--muted)]">
              {[!child ? p.client : null, p.added ? `added ${p.added}` : null].filter(Boolean).join(" · ")}
            </div>
          </td>
          <td className="px-3 py-2.5">
            <StatusPill status={p.status} />
            {p.issues.some((i) => i.startsWith("Tijori still says")) && (
              <div className="mt-1 text-[11px] text-[var(--amber)]">Hours already logged</div>
            )}
            {statusesDisagree(p.status, p.projectStatus) && (
              <div className="mt-1 text-[11px] text-[var(--faint)]">Projects page: {p.projectStatus}</div>
            )}
            <TeamCell p={p} kids={[]} child={child} />
            <IvionChip sites={ivion[p.no]} />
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
            <td colSpan={9} className="space-y-3 px-5 py-4">
              <TeamArea p={p} kids={[]} layout="desktop" />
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
    const mh = hoursOnce(all);
    const area = onceByFile(all).reduce((a, k) => a + (k.tracker?.areaSf || 0), 0);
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
              <Name text={p.name} className="max-w-[260px]" />
              <span className="whitespace-nowrap text-xs text-[var(--muted)]">· {kids.length} sub-projects</span>
            </div>
            <div className="pl-5 text-xs text-[var(--muted)]">{p.client}</div>
          </td>
          <td className="px-3 py-2.5">
            <StatusPill status={p.status} />
            <TeamCell p={p} kids={kids} />
            <IvionChip sites={ivion[p.no]} />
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
            {(createFor === p.no || jobFor(p.no)) && (
              <tr className="border-b border-[var(--border)] bg-[var(--bg)]">
                <td colSpan={9} className="px-5 py-4">
                  <TeamArea p={p} kids={kids} layout="desktop" />
                </td>
              </tr>
            )}
            {(p.tracker || matches(p)) && p.tracker && <Row p={p} child />}
            {shownKids.map((k) => (
              <Row key={k.no} p={k} child />
            ))}
          </>
        )}
      </>
    );
  }

  // ---- phone layout: one card per project ------------------------------
  function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: string; tone?: "red" | "amber" }) {
    const color = tone === "red" ? "text-[var(--red)]" : tone === "amber" ? "text-[var(--amber)]" : "";
    return (
      <div className="min-w-0 rounded-md bg-[var(--bg)] px-2.5 py-2">
        <div className="text-[11px] text-[var(--faint)]">{label}</div>
        <div className={`num truncate text-sm ${color}`}>{value}</div>
        {sub && <div className="truncate text-[11px] text-[var(--muted)]">{sub}</div>}
      </div>
    );
  }

  function MobileCard({ p, child }: { p: ProjectView; child?: boolean }) {
    const isOpen = !!open[p.no];
    const t = p.tracker;
    const waiting = !p.evaluated;
    return (
      <div className={`border-b border-[var(--border)] px-4 py-3 ${child ? "bg-[var(--bg)]/40 pl-7" : ""}`}>
        {/* Top bar: the project on the left; its team status, Create team and the arrow on the right. */}
        <div className="flex items-start gap-3">
          <button onClick={() => setOpen((o) => ({ ...o, [p.no]: !o[p.no] }))} aria-expanded={isOpen} className="min-w-0 flex-1 text-left">
            <div className="flex flex-wrap items-center gap-2">
              <span className="num text-sm font-semibold">{child ? p.no : `#${p.no}`}</span>
              <StatusPill status={p.status} />
            </div>
            <Name text={p.name} className="mt-1 font-medium" />
            <div className="mt-0.5 text-xs text-[var(--muted)]">
              {[!child ? p.client : null, p.added ? `added ${p.added}` : null].filter(Boolean).join(" · ")}
            </div>
          </button>
          <div className="flex shrink-0 items-center gap-2 pt-0.5">
            <TeamCell p={p} kids={[]} child={child} inBar />
            <button
              onClick={() => setOpen((o) => ({ ...o, [p.no]: !o[p.no] }))}
              aria-label={isOpen ? "Close project" : "Open project"}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--faint)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
            >
              {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>
          </div>
        </div>

        <button onClick={() => setOpen((o) => ({ ...o, [p.no]: !o[p.no] }))} aria-expanded={isOpen} className="block w-full text-left">
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Stat
              label="Tracker updated"
              value={t ? fmtDate(t.modified) : p.pendingRead ? "Reading…" : waiting ? "Not yet" : "Not found"}
              sub={t ? ago(t.modified, now) : undefined}
              tone={!t && !waiting && !p.pendingRead ? "red" : p.stale ? "amber" : undefined}
            />
            <Stat
              label="Area SF"
              value={t?.areaSf ? num(t.areaSf) : t || p.evaluated ? "missing" : "—"}
              tone={!t?.areaSf && p.evaluated && !p.pendingRead ? "red" : undefined}
            />
            <Stat label="Total MH" value={p.totalHours > 0 ? num(Math.round(p.totalHours)) : "—"} />
          </div>

          {t && (
            <div className="mt-3">
              <SheetChips sheets={p.sheets} known={p.teamKnown} fluid />
            </div>
          )}

          {p.issues.length > 0 ? (
            <ul className="mt-2.5 space-y-0.5 text-xs text-[var(--red)]">
              {p.issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          ) : p.complete ? (
            <div className="mt-2.5 text-xs text-[var(--green)]">Complete</div>
          ) : null}
        </button>
        <IvionChip sites={ivion[p.no]} />

        {isOpen && (
          <div className="mt-3 space-y-3">
            <div className="text-xs leading-relaxed">{teamLine(p)}</div>
            <TeamArea p={p} kids={[]} layout="mobile" />
            <Details p={p} />
          </div>
        )}
      </div>
    );
  }

  function MobileGroup({ p, kids, shownKids }: { p: ProjectView; kids: ProjectView[]; shownKids: ProjectView[] }) {
    const isOpen = filtering || !!groupOpen[p.no];
    const all = [p, ...kids];
    const done = kids.filter((k) => k.complete).length;
    const evaluated = kids.filter((k) => k.evaluated).length;
    const gaps = kids.filter((k) => k.issues.length).length;
    return (
      <div className="border-b border-[var(--border)]">
        <div className="flex items-start gap-3 px-4 pt-3">
          <button onClick={() => setGroupOpen((g) => ({ ...g, [p.no]: !g[p.no] }))} aria-expanded={isOpen} className="min-w-0 flex-1 text-left">
            <div className="flex flex-wrap items-center gap-2">
              <span className="num text-sm font-semibold">#{p.no}</span>
              <StatusPill status={p.status} />
            </div>
            <Name text={p.name} className="mt-1 font-medium" />
            <div className="mt-0.5 text-xs text-[var(--accent)]">{kids.length} sub-projects</div>
          </button>
          <div className="flex shrink-0 items-center gap-2 pt-0.5">
            <TeamCell p={p} kids={kids} inBar />
            <button
              onClick={() => setGroupOpen((g) => ({ ...g, [p.no]: !g[p.no] }))}
              aria-label={isOpen ? "Close project" : "Open project"}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--faint)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
            >
              {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>
          </div>
        </div>
        <button onClick={() => setGroupOpen((g) => ({ ...g, [p.no]: !g[p.no] }))} aria-expanded={isOpen} className="block w-full px-4 pb-3 text-left">
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Stat label="Complete" value={`${done} of ${evaluated}`} />
            <Stat label="Area SF" value={num(onceByFile(all).reduce((a, k) => a + (k.tracker?.areaSf || 0), 0)) || "—"} />
            <Stat label="Total MH" value={num(Math.round(hoursOnce(all)))} />
          </div>
          {gaps > 0 ? (
            <div className="mt-2.5 text-xs text-[var(--red)]">
              {gaps} sub-project{gaps > 1 ? "s" : ""} with gaps
            </div>
          ) : (
            <div className="mt-2.5 text-xs text-[var(--green)]">Complete</div>
          )}
        </button>
        <div className="px-4 pb-2 empty:hidden">
          <IvionChip sites={ivion[p.no]} />
        </div>
        {isOpen && (
          <div className="border-t border-[var(--border)]">
            {(createFor === p.no || jobFor(p.no)) && (
              <div className="p-3">
                <TeamArea p={p} kids={kids} layout="mobile" />
              </div>
            )}
            {p.tracker && <MobileCard p={p} child />}
            {shownKids.map((k) => (
              <MobileCard key={k.no} p={k} child />
            ))}
          </div>
        )}
      </div>
    );
  }

  const noData = data && projects.length === 0;

  return (
    <PageShell
      title="Time Tracking"
      action={
        data && projects.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setManualAsk({ kind: "team" })}>Create team</Button>
            <Button onClick={() => setManualAsk({ kind: "channel" })}>Add channel</Button>
            <Button onClick={() => { setTeamsError(null); setTeamsOpen(true); }}>
              <Send size={16} />
              Share report on Teams
            </Button>
            <Button variant="primary" onClick={() => setReportOpen(true)}>
              <FileSpreadsheet size={16} />
              Generate report
            </Button>
          </div>
        ) : undefined
      }
      subtitle={
        <>
          Every Tijori project, with its Production Tracker team and status, checked against its time tracker in Teams.
          {data?.trackersUpdatedAt && ` Trackers last read ${ago(data.trackersUpdatedAt, now)}`}
          {data?.tijoriUpdatedAt && `, Tijori ${ago(data.tijoriUpdatedAt, now)}.`}
        </>
      }
    >
      <SubTabs tabs={TEAMS_TABS} active="time-tracking" label="Teams" />
      <SyncProgressBar />

      {/* A team or channel made by hand: reviewed here before SyncHub makes it. */}
      {manualPlan && (
        <div className="mb-4">
          <CreateTeamPanel
            layout={typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches ? "desktop" : "mobile"}
            plan={manualPlan}
            onPlan={setManualPlan}
            subsCount={0}
            confirm={manualConfirm}
            onConfirm={setManualConfirm}
            onClose={() => {
              setManualPlan(null);
              setManualConfirm(false);
            }}
            onQueued={(j) => {
              setTeamJobs((list) => [...list, j]);
              setManualPlan(null);
              setManualConfirm(false);
              loadTeamJobs();
            }}
          />
        </div>
      )}
      {manualAsk && (
        <ManualStart
          ask={manualAsk}
          teams={data?.activeTeamNames || []}
          onClose={() => setManualAsk(null)}
          onStart={(plan) => {
            setManualAsk(null);
            setManualConfirm(false);
            setManualPlan(plan);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      )}
      {/* Requests made by hand (not under a Tijori project) and how they went. */}
      {teamJobs.filter((j) => j.no.startsWith("manual-") || (!projects.some((x) => x.no === j.no) && !["done", "failed"].includes(j.status))).slice(-3).map((j) => (
        <div key={j.id} className="mb-3 max-w-3xl rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
          <TeamJobReport job={j} />
        </div>
      ))}

      {error && !data && (
        <div className="mb-4 rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-4 py-3 text-sm text-[var(--red)]">
          {error}
        </div>
      )}
      {error && data && (
        <div className="mb-4 rounded-lg border border-[var(--amber)]/30 bg-[var(--amber)]/10 px-4 py-2 text-sm text-[var(--amber)]">
          Couldn&apos;t refresh just now ({error}). Showing the last data; it tries again when you come back to this page.
        </div>
      )}

      {!data && !error && <div className="text-sm text-[var(--muted)]">Loading…</div>}

      {/* A Teams report stopped before posting: say why, with Continue / Cancel. */}
      {teamsJob?.status === "blocked" && !teamsOpen && (
        <div className="mb-4 max-w-2xl">
          <TeamsJobStatus
            job={teamsJob}
            onAction={async (action) => {
              await authFetch("/api/teams-post", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) }).catch(() => null);
              await loadTeamsJob();
            }}
          />
        </div>
      )}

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
            <div className="col-span-2 md:col-span-1">
            <Card title="Projects shown" value={kpi.total} accent="blue" hint={`${num(Math.round(kpi.hours))} man-hours logged`} />
            </div>
            <Card title="Trackers complete" value={kpi.complete} accent="green" />
            <Card title="Entries missing" value={kpi.missing} accent="red" />
            <Card title="Area SF missing" value={kpi.area} accent="amber" />
            <Card title="No tracker found" value={kpi.noTracker} accent="neutral" />
          </div>

          <div className="mb-3">
            <ChipRow>
              {[["All", statusChips.all] as const, ...statusChips.list].map(([k, n]) => (
                <Chip
                  key={k}
                  active={k === "All" ? statuses.length === 0 : statuses.includes(k)}
                  onClick={() => toggleStatus(k)}
                  count={n}
                >
                  {k}
                </Chip>
              ))}
              <Chip active={onlyIssues} onClick={() => setOnlyIssues((v) => !v)} tone="red">
                Only with issues
              </Chip>
            </ChipRow>
          </div>

          <div className="mb-4 grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center">
            <div className="col-span-2 md:w-64">
              <SearchBox value={search} onChange={setSearch} placeholder="Search project, client, person" className="md:w-64" />
            </div>
            <select value={source} onChange={(e) => setSource(e.target.value as Source)} className={`${fieldClass} min-w-0`} aria-label="Where the project is">
              <option value="all">All Tijori projects</option>
              <optgroup label="In Tijori">
                <option value="active">Production Tracker (active)</option>
                <option value="archive">Production Tracker archive</option>
                <option value="projects">Not in Production Tracker</option>
              </optgroup>
              <optgroup label={data?.teamsReadAt ? "Project's team in Teams" : "Project's team (waiting for SyncHub's Teams list)"}>
                <option value="team-active" disabled={!data?.teamsReadAt}>Active teams ({teamCounts.active})</option>
                <option value="team-archived" disabled={!data?.teamsReadAt}>Archived teams ({teamCounts.archived})</option>
                <option value="team-none" disabled={!data?.teamsReadAt}>Team not created yet ({teamCounts.none})</option>
              </optgroup>
              <optgroup label="Tracker location">
                <option value="onedrive">Tracker in OneDrive</option>
              </optgroup>
            </select>
            <select value={client} onChange={(e) => setClient(e.target.value)} className={`${fieldClass} min-w-0 md:max-w-[200px]`} aria-label="Client">
              <option value="">All clients</option>
              {options.clients.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select value={person} onChange={(e) => setPerson(e.target.value)} className={`${fieldClass} min-w-0 md:max-w-[180px]`} aria-label="Team member">
              <option value="">Anyone on the team</option>
              {options.people.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select value={issue} onChange={(e) => setIssue(e.target.value)} className={`${fieldClass} min-w-0`} aria-label="Issue">
              <option value="">Any issue</option>
              {options.issues.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select value={updated} onChange={(e) => setUpdated(e.target.value)} className={`${fieldClass} min-w-0`} aria-label="Tracker last updated">
              <option value="">Tracker updated: any time</option>
              <option value="7">Updated in the last 7 days</option>
              <option value="30">Updated in the last 30 days</option>
              <option value="older">Not updated for 30+ days</option>
              <option value="none">No tracker</option>
            </select>
            {options.categories.length > 0 && (
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${fieldClass} min-w-0 md:max-w-[170px]`} aria-label="Category">
                <option value="">All categories</option>
                {options.categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            )}
            <select value={sort} onChange={(e) => setSort(e.target.value)} className={`${fieldClass} min-w-0 md:ml-auto`} aria-label="Sort">
              <option value="added">Sort: newest added</option>
              <option value="no">Sort: project number</option>
              <option value="updated">Sort: tracker updated</option>
              <option value="hours">Sort: most man-hours</option>
              <option value="area">Sort: largest area</option>
              <option value="issues">Sort: most issues</option>
            </select>
            {filtering && (
              <button onClick={clearFilters} className="col-span-2 h-10 px-2 text-sm text-[var(--accent)] hover:underline md:col-span-1">
                Clear filters
              </button>
            )}
          </div>

          <div className="hidden overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] lg:block">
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
                      {(source === "team-active" || source === "team-archived" || source === "team-none") && !data?.teamsReadAt
                        ? "SyncHub hasn't read your Teams list yet. Click “Read Teams list” in the SyncHub extension."
                        : "No projects match this filter."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] lg:hidden">
            {visible.map(({ p, kids, shownKids }) =>
              kids.length ? (
                <MobileGroup key={p.no} p={p} kids={kids} shownKids={shownKids} />
              ) : (
                <MobileCard key={p.no} p={p} />
              )
            )}
            {visible.length === 0 && (
              <div className="px-4 py-10 text-center text-sm text-[var(--muted)]">No projects match this filter.</div>
            )}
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

      <Modal
        open={reportOpen}
        onClose={() => !reportBusy && setReportOpen(false)}
        title="Generate report"
        subtitle="An Excel file of the projects this page is showing."
        footer={
          <>
            <Button onClick={() => setReportOpen(false)} disabled={reportBusy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={generateReport} disabled={reportBusy || reportRows.length === 0}>
              {reportBusy ? "Generating…" : "Generate report"}
            </Button>
          </>
        }
      >
        {activeFilters.length > 0 ? (
          <>
            <p className="text-sm text-[var(--text)]">
              These filters are on. Do you want the report with the current filters?
            </p>
            <ul className="mt-3 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--bg)]">
              {activeFilters.map(([k, v]) => (
                <li key={k} className="flex items-start justify-between gap-4 px-3 py-2 text-sm">
                  <span className="shrink-0 text-[var(--muted)]">{k}</span>
                  <span className="text-right [overflow-wrap:anywhere]">{v}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm text-[var(--text)]">No filters are on. The report will include every project.</p>
        )}
        <p className="mt-3 text-sm text-[var(--muted)]">
          <span className="num text-[var(--text)]">{reportRows.length}</span> project
          {reportRows.length === 1 ? "" : "s"} · sorted by {(SORT_LABEL[sort] || sort).toLowerCase()}
        </p>
        {reportError && (
          <p role="alert" className="mt-3 rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-3 py-2 text-sm text-[var(--red)]">
            {reportError}
          </p>
        )}
      </Modal>

      <Modal
        open={teamsOpen}
        onClose={() => !teamsBusy && setTeamsOpen(false)}
        title="Share report on Teams"
        subtitle={
          teamsChannel
            ? `Posts a Time Tracker Alert in ${teamsChannel.channel} (${teamsChannel.team}) and tags the managers.`
            : "Posts a Time Tracker Alert in the Teams channel and tags the managers."
        }
        footer={
          <>
            <Button onClick={() => setTeamsOpen(false)} disabled={teamsBusy}>
              {teamsPending || teamsJob?.status === "posted" ? "Close" : "Cancel"}
            </Button>
            <Button
              variant="primary"
              onClick={shareOnTeams}
              disabled={teamsBusy || teamsPending || reportRows.length === 0}
            >
              <Send size={16} />
              {teamsBusy ? "Preparing…" : teamsPending ? "Posting…" : "Post to Teams"}
            </Button>
          </>
        }
      >
        {activeFilters.length > 0 ? (
          <>
            <p className="text-sm text-[var(--text)]">
              These filters are on. Do you want to post the report with the current filters?
            </p>
            <ul className="mt-3 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--bg)]">
              {activeFilters.map(([k, v]) => (
                <li key={k} className="flex items-start justify-between gap-4 px-3 py-2 text-sm">
                  <span className="shrink-0 text-[var(--muted)]">{k}</span>
                  <span className="text-right [overflow-wrap:anywhere]">{v}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm text-[var(--text)]">No filters are on. The post will cover every project.</p>
        )}
        <p className="mt-3 text-sm text-[var(--muted)]">
          Projects with something incomplete go in the post, with the Arch, MEP and QC managers tagged in their columns. A
          long report is split into numbered posts. SyncHub types it into Teams from your browser, so it appears under your
          name, usually within a few minutes.
        </p>
        {teamsJob && (
          <TeamsJobStatus
            job={teamsJob}
            onAction={async (action) => {
              await authFetch("/api/teams-post", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) }).catch(() => null);
              await loadTeamsJob();
            }}
          />
        )}
        {teamsError && (
          <p role="alert" className="mt-3 rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-3 py-2 text-sm text-[var(--red)]">
            {teamsError}
          </p>
        )}
      </Modal>
    </PageShell>
  );
}

type TeamsJobView = {
  id: string;
  status: "queued" | "posting" | "posted" | "failed" | "blocked";
  createdAt: string;
  finishedAt?: string;
  title: string;
  parts?: number;
  channel: { team: string; channel: string };
  result?: { tagged: string[]; untagged: string[]; error?: string };
};

const timeOf = (iso?: string) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";

// How the last Teams post went.
function TeamsJobStatus({ job, onAction }: { job: TeamsJobView; onAction: (a: "continue" | "cancel") => Promise<void> }) {
  const [acting, setActing] = useState<string | null>(null);
  const act = async (a: "continue" | "cancel") => {
    setActing(a);
    await onAction(a);
    setActing(null);
  };
  const tone =
    job.status === "posted" ? "var(--green)" : job.status === "failed" ? "var(--red)" : job.status === "blocked" ? "var(--amber)" : "var(--accent)";
  const text =
    job.status === "queued"
      ? "Waiting for SyncHub to pick it up (the dashboard wakes it straight away)…"
      : job.status === "posting"
        ? `Posting in ${job.channel.channel}…`
        : job.status === "posted"
          ? `Posted in ${job.channel.channel} at ${timeOf(job.finishedAt)}${job.parts && job.parts > 1 ? ` (${job.parts} posts)` : ""}.`
          : job.status === "blocked"
            ? `Nothing was posted: ${job.result?.error || "SyncHub needs you."} Fix it, then press Continue.`
            : job.result?.error || "Posting failed.";
  return (
    <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm">
      <p className="text-xs text-[var(--muted)]">Last post · {timeOf(job.createdAt)}</p>
      <p className="mt-0.5 [overflow-wrap:anywhere]">{job.title}</p>
      <p className="mt-1" style={{ color: tone }}>
        {text}
      </p>
      {job.status === "blocked" && (
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => act("continue")} disabled={!!acting} className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-60">
            {acting === "continue" ? "Sending…" : "Continue"}
          </button>
          <button type="button" onClick={() => act("cancel")} disabled={!!acting} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-60">
            Cancel
          </button>
        </div>
      )}
      {job.status === "posted" && job.result && (
        <>
          {job.result.tagged.length > 0 && (
            <p className="mt-1 text-[var(--muted)]">
              Tagged: <span className="text-[var(--text)]">{job.result.tagged.join(", ")}</span>
            </p>
          )}
          {job.result.untagged.length > 0 && (
            <p className="mt-1 text-[var(--muted)]">
              Not tagged (not found in the @ list), written as plain names:{" "}
              <span className="text-[var(--amber)]">{job.result.untagged.join(", ")}</span>. Add them to the channel&apos;s team so they are tagged next time.
            </p>
          )}
        </>
      )}
    </div>
  );
}

// A project whose team (P-<number>-…) doesn't exist in Teams yet.
function NoTeamTag() {
  return (
    <span
      className={`inline-flex w-fit items-center rounded-full border border-[var(--amber)]/40 bg-[var(--amber)]/10 px-2 py-0.5 text-[11px] text-[var(--amber)]`}
    >
      Team not created yet
    </span>
  );
}

// ---------------------------------------------------------------------------
// A project's IVION sites in one line: live or unloaded, and anything
// processing or waiting. Opens the site on the IVION page.

type IvSum = { site: string; live: string; panoramas: number; storage: string; processing: number; uploading: number; ready: number; toDownload: number; toAlign: number };

function IvionChip({ sites }: { sites?: IvSum[] }) {
  if (!sites || !sites.length) return null;
  return (
    <div className="mt-1 flex flex-col gap-0.5">
      {sites.map((x) => {
        const parts = [
          x.processing ? `${x.processing} processing` : "",
          x.uploading ? `${x.uploading} uploading` : "",
          x.ready ? `${x.ready} ready for processing` : "",
          x.toDownload ? `${x.toDownload} to download & align` : "",
          x.toAlign ? `${x.toAlign} to align` : "",
        ].filter(Boolean);
        const color = x.processing ? "var(--amber)" : x.ready ? "var(--red)" : x.live === "live" ? "var(--green)" : x.live === "unloaded" ? "var(--amber)" : "var(--faint)";
        const state = x.live === "live" ? `Live · ${x.panoramas.toLocaleString("en-US")} panos` : x.live === "unloaded" ? `Unloaded · ${x.storage}` : x.live === "empty" ? "Empty" : "IVION";
        return (
          <a
            key={x.site}
            href={`/ivion?site=${encodeURIComponent(x.site)}`}
            onClick={(e) => e.stopPropagation()}
            title={`IVION site: ${x.site}`}
            className="inline-flex max-w-full items-center gap-1.5 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
          >
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${x.processing ? "animate-pulse" : ""}`} style={{ backgroundColor: color }} />
            <span className="truncate">
              IVION: {state}
              {parts.length ? ` · ${parts.join(" · ")}` : ""}
            </span>
          </a>
        );
      })}
    </div>
  );
}
