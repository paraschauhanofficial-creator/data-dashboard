"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { PageShell, Panel, PageLoading, EmptyState } from "@/components/ui/Page";
import type { Tone } from "@/components/ui/Pill";
import { Chip, ChipRow, SearchBox, Select } from "@/components/ui/Controls";
import SortSelect from "@/components/ui/SortSelect";
import ProjectDetails from "@/components/ProjectDetails";
import ProjectFocus, { ProjectLinks, inProject, useProjectParam } from "@/components/ui/ProjectFocus";
import { ManualFields, ProjectNotes, useManual } from "@/components/ManualPanel";
import { authFetch } from "@/lib/auth-fetch";
import { DRIVE_LABEL, handFields, type ManualEntry, type ManualStore } from "@/lib/project-manual-types";
import { sortProjects, dayMs, type ProjectSort } from "@/lib/sort-projects";
import { getSnapshot, useSnapshot, useSnapshotUpdates } from "@/lib/use-snapshot";
import type { ProjectListRow, ProjectsData } from "@/lib/projects-view";

// Projects: every Tijori project with what Teams, IVION and the drives say
// about it (one saved result, built after theirs, so all pages agree).
// Sub-projects open under their main project.

type IvSum = { site: string; live: string; panoramas: number; storage: string; processing: number; uploading: number; ready: number; toDownload: number; toAlign: number };
type Show = "active" | "awaiting" | "production" | "done" | "delivered" | "attention" | "hand" | "notes" | "all";

const ACTIVE = /await|production|hold|progress/i;
const TEAM: Record<string, { label: string; tone: Tone }> = {
  active: { label: "Team active", tone: "green" },
  archived: { label: "Team archived", tone: "neutral" },
  none: { label: "No team", tone: "amber" },
  unknown: { label: "Team ?", tone: "neutral" },
};
const IV_STAGE: Record<string, { label: string; tone: Tone }> = {
  "coming in": { label: "Data coming in", tone: "amber" },
  processing: { label: "Processing", tone: "amber" },
  "to add": { label: "To add", tone: "blue" },
  "to bundle": { label: "To bundle", tone: "blue" },
  done: { label: "In bundle", tone: "green" },
  "no data": { label: "No data", tone: "neutral" },
  "not needed": { label: "Not needed", tone: "neutral" },
};
const TONE: Record<Tone, string> = { green: "var(--green)", amber: "var(--amber)", red: "var(--red)", blue: "var(--accent)", neutral: "var(--faint)" } as Record<Tone, string>;
const DRIVE: Record<string, { label: string; tone: Tone }> = {
  ok: { label: "On the drive", tone: "green" },
  missing: { label: "Missing data", tone: "red" },
  noFolder: { label: "Not on the drives", tone: "amber" },
  noIvion: { label: "On the drive", tone: "green" },
  notScanned: { label: "Drives not read", tone: "neutral" },
};

// A row with what was set by hand on top (team, IVION, drives).
function withHand(p: ProjectListRow, m: ManualStore): ProjectListRow {
  const e = m.projects[p.no];
  if (!e || !handFields(e).length) return p;
  return {
    ...p,
    teams: e.team ? { ...p.teams, state: e.team.state } : p.teams,
    ivion: e.ivion ? { ...(p.ivion || { sites: 0, live: 0, panoramas: 0, datasets: 0, issues: 0, stage: "" }), stage: e.ivion.state === "na" ? "not needed" : "done", issues: 0 } : p.ivion,
    data: e.drive ? { ...(p.data || { files: 0, missing: 0, folders: [] }), state: "ok", missing: 0 } : p.data,
  };
}
const REVITS = ["2022", "2023", "2024", "2025", "2026", "2027"];

const needsAttention = (p: ProjectListRow) =>
  ACTIVE.test(p.status) && ((/production/i.test(p.status) && p.teams.state === "none") || p.teams.issues.length > 0 || (p.ivion?.issues || 0) > 0 || p.data?.state === "missing");
const fmt = (s?: string) => {
  const t = s ? Date.parse(s) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit" }) : "—";
};

export default function ProjectsPage() {
  return (
    <Suspense>
      <Projects />
    </Suspense>
  );
}

function Projects() {
  const { data: raw, loading, error } = useSnapshot<ProjectsData>("projects", "/api/projects/list");
  const { store: manual, post } = useManual();
  // What was set by hand shows straight away (the saved result follows).
  const data = useMemo(() => (raw ? { ...raw, projects: raw.projects.map((p) => withHand(p, manual)) } : raw), [raw, manual]);
  // What SyncHub says, for "Automatic · …" next to a value set by hand.
  const auto = useMemo(() => new Map((raw?.projects || []).map((p) => [p.no, p])), [raw]);
  // ?project=804: that project only, its details open.
  const [project, clearProject] = useProjectParam();
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("active");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<ProjectSort>("newest");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [details, setDetails] = useState<string | null>(null); // the full details window
  const [exp, setExp] = useState<string | null>(() => project || null); // the row opened under it
  const [ivion, setIvion] = useState<Record<string, IvSum[]>>({});

  // Each project's IVION sites for the details panel.
  const loadIvion = useCallback(async () => {
    const d = await getSnapshot<{ projects: Record<string, IvSum[]> }>("ivion-projects", "/api/ivion/projects").catch(() => null);
    if (d) setIvion(d.projects || {});
  }, []);
  useEffect(() => {
    const t = setTimeout(loadIvion, 0);
    return () => clearTimeout(t);
  }, [loadIvion]);
  useSnapshotUpdates(["ivion-projects"], loadIvion);

  const groups = useMemo(() => {
    if (!data) return [];
    const t = q.trim().toLowerCase();
    const fits = (p: ProjectListRow) => {
      if (status && p.status !== status) return false;
      if (t && ![p.no, `p${p.no}`, p.name, p.client, p.teams.name || "", ...(p.data?.folders || [])].some((v) => v.toLowerCase().includes(t))) return false;
      if (show === "active") return ACTIVE.test(p.status);
      if (show === "awaiting") return /await/i.test(p.status);
      if (show === "production") return /production|progress/i.test(p.status) && !/done/i.test(p.status);
      if (show === "done") return /production done|qc/i.test(p.status);
      if (show === "delivered") return /deliver/i.test(p.status);
      if (show === "attention") return needsAttention(p);
      if (show === "hand") return handFields(manual.projects[p.no]).length > 0;
      if (show === "notes") return (manual.projects[p.no]?.notes?.length || 0) > 0;
      return true;
    };
    // Main projects with their sub-projects; a group shows if any of it fits.
    const byMain = new Map<string, { main: ProjectListRow | null; subs: ProjectListRow[] }>();
    for (const p of data.projects) {
      const g = byMain.get(p.main) || { main: null, subs: [] };
      if (p.no === p.main) g.main = p;
      else g.subs.push(p);
      byMain.set(p.main, g);
    }
    const list = [...byMain.entries()]
      .map(([no, g]) => ({ no, main: g.main, subs: g.subs.sort((a, b) => a.no.localeCompare(b.no, undefined, { numeric: true })), lead: g.main || g.subs[0] }))
      .filter((g) => (project ? inProject(project, g.no, g.subs.map((x) => x.no)) : [g.main, ...g.subs].some((p) => p && fits(p))));
    return sortProjects(list, sort, (g) => g.no, (g) => Math.max(...[g.main, ...g.subs].map((p) => dayMs(p?.added))));
  }, [data, q, show, status, sort, project, manual]);

  if (loading && !data) return <PageLoading />;
  const count = (f: (p: ProjectListRow) => boolean) => (data ? data.projects.filter(f).length : 0);

  return (
    <PageShell title="Projects" subtitle="Every Tijori project with its team, time tracker, IVION data and project drives. Click one for its details, notes and to set anything by hand.">
      {error && !data && <p className="text-sm text-[var(--red)]">{error}</p>}
      <ProjectFocus no={project} onClear={clearProject} count={data ? groups.length : undefined} />
      {data && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <SearchBox value={q} onChange={setQ} placeholder="Project number, name, client, folder" className="w-full sm:w-72" />
            <Select value={status} onChange={setStatus} label="Tijori status" className="w-full sm:w-52">
              <option value="">Every status</option>
              {data.statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
            <SortSelect value={sort} onChange={setSort} />
          </div>
          <div className="mb-4">
            <ChipRow>
              <Chip active={show === "active"} onClick={() => setShow("active")} count={count((p) => ACTIVE.test(p.status))}>
                All active
              </Chip>
              <Chip active={show === "awaiting"} onClick={() => setShow("awaiting")} count={count((p) => /await/i.test(p.status))}>
                Awaiting data
              </Chip>
              <Chip active={show === "production"} onClick={() => setShow("production")} count={count((p) => /production|progress/i.test(p.status) && !/done/i.test(p.status))}>
                In production
              </Chip>
              <Chip active={show === "done"} onClick={() => setShow("done")} count={count((p) => /production done|qc/i.test(p.status))}>
                Production done
              </Chip>
              <Chip active={show === "delivered"} onClick={() => setShow("delivered")} count={count((p) => /deliver/i.test(p.status))}>
                Delivered
              </Chip>
              <Chip active={show === "attention"} onClick={() => setShow("attention")} count={count(needsAttention)} tone="red">
                Needs attention
              </Chip>
              <Chip active={show === "hand"} onClick={() => setShow("hand")} count={count((p) => handFields(manual.projects[p.no]).length > 0)}>
                Set by hand
              </Chip>
              <Chip active={show === "notes"} onClick={() => setShow("notes")} count={count((p) => (manual.projects[p.no]?.notes?.length || 0) > 0)}>
                With notes
              </Chip>
              <Chip active={show === "all"} onClick={() => setShow("all")} count={data.projects.length}>
                All
              </Chip>
            </ChipRow>
          </div>

          <Panel className="overflow-hidden">
            <div className={`hidden h-8 items-center border-b border-[var(--border)] px-3.5 text-[11px] text-[var(--faint)] lg:grid ${COLS}`}>
              <span className="pl-6">Project</span>
              <span>Scope</span>
              <span>Teams</span>
              <span>IVION</span>
              <span>Drives &amp; Revit</span>
              <span className="text-right">Target</span>
              <span />
            </div>
            {groups.length === 0 && <EmptyState title="No projects match">Change the search or filters.</EmptyState>}
            <ul>
              {groups.map((g) => {
                const lead = g.main || g.lead;
                const subs = g.main ? g.subs : g.subs.slice(1);
                return (
                  <li key={g.no}>
                    <Row
                      p={lead}
                      entry={manual.projects[lead.no]}
                      subs={g.main ? g.subs.length : 0}
                      subsOpen={!!open[g.no]}
                      onSubs={g.main && g.subs.length ? () => setOpen((o) => ({ ...o, [g.no]: !o[g.no] })) : undefined}
                      expanded={exp === lead.no}
                      onExpand={() => setExp((x) => (x === lead.no ? null : lead.no))}
                    />
                    {exp === lead.no && <Expanded p={lead} auto={auto.get(lead.no) || lead} entry={manual.projects[lead.no]} post={post} onDetails={() => setDetails(lead.no)} />}
                    {(open[g.no] || !g.main) &&
                      subs.map((s) => (
                        <div key={s.no}>
                          <Row p={s} sub entry={manual.projects[s.no]} expanded={exp === s.no} onExpand={() => setExp((x) => (x === s.no ? null : s.no))} />
                          {exp === s.no && <Expanded p={s} auto={auto.get(s.no) || s} entry={manual.projects[s.no]} post={post} onDetails={() => setDetails(s.no)} />}
                        </div>
                      ))}
                  </li>
                );
              })}
            </ul>
            <p className="flex items-center gap-1.5 px-3.5 py-2 text-[11px] text-[var(--faint)]">
              <span className="h-[5px] w-[5px] rounded-full bg-[var(--amber)]" /> Set by hand
            </p>
          </Panel>
        </>
      )}
      <ProjectDetails no={details} ivion={details ? ivion[details] : undefined} onClose={() => setDetails(null)} />
    </PageShell>
  );
}

const COLS = "lg:grid-cols-[minmax(0,2.5fr)_minmax(0,1.1fr)_minmax(0,1.15fr)_minmax(0,1.15fr)_minmax(0,1.15fr)_4.5rem_1rem] lg:gap-4";

function scopeText(p: ProjectListRow) {
  return [p.scope.archEmd && `Arch ${p.scope.archEmd}`, p.scope.mepEmd && `MEP ${p.scope.mepEmd}`, p.scope.tier, p.scope.areaSf ? `${Math.round(p.scope.areaSf).toLocaleString("en-US")} SF` : p.scope.areaText].filter(Boolean) as string[];
}
function teamOf(p: ProjectListRow) {
  const t = TEAM[p.teams.state] || TEAM.unknown;
  const more = p.teams.evaluated ? (p.teams.tracker ? `${p.teams.hours.toLocaleString("en-US")} h${p.teams.issues.length ? ` · ${p.teams.issues[0]}` : p.teams.complete ? " · complete" : ""}` : "No tracker") : "Tracker not due";
  return { ...t, more };
}
function ivionOf(p: ProjectListRow) {
  if (!p.ivion) return { label: "No IVION site", tone: "neutral" as Tone, more: "" };
  const st = IV_STAGE[p.ivion.stage] || IV_STAGE["no data"];
  return {
    label: p.ivion.issues ? `${p.ivion.issues} to check` : st.label,
    tone: (p.ivion.issues ? "red" : st.tone) as Tone,
    more: p.ivion.sites ? `${p.ivion.sites} ${p.ivion.sites === 1 ? "site" : "sites"} · ${p.ivion.datasets} datasets` : "",
  };
}
function driveOf(p: ProjectListRow, e: ManualEntry | undefined) {
  if (e?.drive) return { label: DRIVE_LABEL[e.drive.state], tone: (e.drive.state === "ok" ? "green" : "neutral") as Tone, more: revitText(p) };
  if (!p.data) return { label: "—", tone: "neutral" as Tone, more: "" };
  const d = DRIVE[p.data.state] || DRIVE.notScanned;
  return { label: p.data.state === "missing" ? `${p.data.missing} not on drive` : d.label, tone: d.tone, more: revitText(p) };
}
const revitText = (p: ProjectListRow) => (p.data ? `${p.data.revit ? `Revit ${p.data.revit}` : "Revit —"}${p.data.aligned != null ? (p.data.aligned ? " · aligned" : " · not aligned") : ""}` : "");

// One project in one slim line; click it for its details, notes and to set
// anything by hand.
function Row({
  p,
  entry,
  subs = 0,
  sub,
  subsOpen,
  onSubs,
  expanded,
  onExpand,
}: {
  p: ProjectListRow;
  entry: ManualEntry | undefined;
  subs?: number;
  sub?: boolean;
  subsOpen?: boolean;
  onSubs?: () => void;
  expanded: boolean;
  onExpand: () => void;
}) {
  const scope = scopeText(p);
  const team = teamOf(p);
  const iv = ivionOf(p);
  const dr = driveOf(p, entry);
  const notes = entry?.notes?.length || 0;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onExpand}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), onExpand())}
      aria-expanded={expanded}
      className={`grid cursor-pointer grid-cols-2 items-center gap-x-3 gap-y-1 border-b border-[var(--border)] px-3.5 py-2 hover:bg-white/[0.02] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)] lg:h-10 lg:py-0 ${COLS} ${expanded ? "bg-white/[0.03]" : ""} ${sub ? "bg-[var(--bg)]/60" : ""}`}
    >
      <span className={`col-span-2 flex min-w-0 items-baseline gap-2 lg:col-span-1 ${sub ? "pl-6" : ""}`}>
        {onSubs ? (
          <button type="button" onClick={(e) => (e.stopPropagation(), onSubs())} aria-expanded={subsOpen} aria-label={subsOpen ? "Hide sub-projects" : `Show ${subs} sub-projects`} className="self-center text-[var(--faint)] hover:text-[var(--text)]">
            {subsOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
        ) : (
          !sub && <span className="w-[15px] shrink-0" />
        )}
        <span className={`num shrink-0 whitespace-nowrap text-[12.5px] font-semibold ${sub ? "text-[var(--muted)]" : "text-[var(--accent)]"}`}>P{p.no}</span>
        <span className="truncate text-[13px] font-medium" title={p.name}>
          {p.name || "—"}
        </span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--faint)]">
          {[p.client, p.status, subs ? `${subs} sub-projects` : ""].filter(Boolean).join(" · ")}
        </span>
        {notes > 0 && <span className="shrink-0 text-[11px] text-[var(--faint)]" title={`${notes} notes`}>💬 {notes}</span>}
      </span>
      <span className="hidden min-w-0 truncate text-[12px] text-[var(--muted)] lg:block" title={scope.join(" · ")}>
        {scope.length ? scope.join(" · ") : "—"}
      </span>
      <Dot label={team.label} more={team.more} tone={team.tone} hand={!!entry?.team} />
      <Dot label={iv.label} more={iv.more} tone={iv.tone} hand={!!entry?.ivion} />
      <Dot label={dr.label} more={dr.more} tone={dr.tone} hand={!!entry?.drive || !!entry?.folder} />
      <span className="num hidden text-right text-[11.5px] text-[var(--muted)] lg:block">{fmt(p.target)}</span>
      <span className="hidden justify-end text-[var(--faint)] lg:flex">{expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
    </div>
  );
}

// A value as a coloured dot, its label and (faint) more.
function Dot({ label, more, tone, hand }: { label: string; more?: string; tone: Tone; hand?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[12px]" title={[label, more].filter(Boolean).join(" · ")}>
      <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ backgroundColor: TONE[tone] || "var(--faint)" }} />
      <span className="truncate">{label}</span>
      {more && <span className="hidden truncate text-[11px] text-[var(--faint)] 2xl:inline">{more}</span>}
      {hand && <span className="h-[5px] w-[5px] shrink-0 rounded-full bg-[var(--amber)]" aria-label="Set by hand" />}
    </span>
  );
}

// Opened under a project's row: its details, what can be set by hand, notes.
function Expanded({ p, auto: a, entry, post, onDetails }: { p: ProjectListRow; auto: ProjectListRow; entry: ManualEntry | undefined; post: (b: Record<string, unknown>) => Promise<boolean>; onDetails: () => void }) {
  const team = teamOf(p);
  const iv = ivionOf(p);
  const scope = scopeText(p);
  // Revit check (also on the Data page): saved at once, shown before the saved result catches up.
  const [revit, setRevit] = useState<{ aligned?: boolean; revit?: string }>({ aligned: p.data?.aligned, revit: p.data?.revit });
  const saveRevit = async (patch: { aligned?: boolean; revit?: string }) => {
    setRevit((r) => ({ ...r, ...patch }));
    await authFetch("/api/data-checks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ no: p.no, ...patch }) }).catch(() => null);
  };
  const facts: [string, string][] = [
    ["Status", p.status ? `${p.status} (Tijori)` : "—"],
    ["Scope", scope.join(" · ") || "—"],
    ["Team", p.teams.name || team.label],
    ["Time Tracker", team.more],
    ["IVION", [iv.label, iv.more].filter(Boolean).join(" · ")],
    ["Folder", p.data?.folders?.join(" · ") || "No project folder found"],
    ["Target", fmt(p.target)],
  ];
  return (
    <div className="grid gap-6 border-b border-[var(--border)] bg-[var(--bg)] px-3.5 py-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.25fr)_minmax(0,1fr)] lg:pl-12">
      <div className="min-w-0">
        <h4 className="mb-2 text-[11.5px] font-medium text-[var(--muted)]">Details</h4>
        <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-[12.5px]">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-[var(--faint)]">{k}</dt>
              <dd className="min-w-0 break-words">{v}</dd>
            </div>
          ))}
        </dl>
        <ProjectLinks no={p.no} className="mt-3" />
        <button type="button" onClick={onDetails} className="mt-2 text-xs text-[var(--accent)] hover:underline">
          Full details (sites, sheets, team channels)
        </button>
      </div>
      <ManualFields
        no={p.no}
        entry={entry}
        fields={["team", "ivion", "drive", "folder"]}
        post={post}
        auto={{
          team: (TEAM[a.teams.state] || TEAM.unknown).label.replace(/^Team /, ""),
          ivion: a.ivion ? (IV_STAGE[a.ivion.stage] || IV_STAGE["no data"]).label : "No site",
          drive: a.data ? (DRIVE[a.data.state] || DRIVE.notScanned).label : "—",
          folder: a.data?.folders?.find((f) => !f.startsWith("Set by hand")),
        }}
      >
        <span className="text-[var(--muted)]">Revit</span>
        <span className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" checked={!!revit.aligned} onChange={(e) => saveRevit({ aligned: e.target.checked })} className="h-3.5 w-3.5 accent-[var(--green)]" />
            <span className={revit.aligned ? "text-[var(--green)]" : "text-[var(--muted)]"}>Aligned</span>
          </label>
          <select value={revit.revit || ""} onChange={(e) => saveRevit({ revit: e.target.value })} aria-label="Revit version" className="h-7 rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 text-xs">
            <option value="">Revit —</option>
            {REVITS.map((v) => (
              <option key={v} value={v}>
                Revit {v}
              </option>
            ))}
          </select>
        </span>
      </ManualFields>
      <ProjectNotes no={p.no} entry={entry} post={post} />
    </div>
  );
}
