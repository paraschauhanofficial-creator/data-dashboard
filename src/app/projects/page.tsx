"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { PageShell, Panel, PageLoading, EmptyState } from "@/components/ui/Page";
import Pill, { type Tone } from "@/components/ui/Pill";
import { Chip, ChipRow, SearchBox, Select } from "@/components/ui/Controls";
import SortSelect from "@/components/ui/SortSelect";
import ProjectDetails from "@/components/ProjectDetails";
import ProjectFocus, { inProject, useProjectParam } from "@/components/ui/ProjectFocus";
import { sortProjects, dayMs, type ProjectSort } from "@/lib/sort-projects";
import { getSnapshot, useSnapshot, useSnapshotUpdates } from "@/lib/use-snapshot";
import type { ProjectListRow, ProjectsData } from "@/lib/projects-view";

// Projects: every Tijori project with what Teams, IVION and the drives say
// about it (one saved result, built after theirs, so all pages agree).
// Sub-projects open under their main project.

type IvSum = { site: string; live: string; panoramas: number; storage: string; processing: number; uploading: number; ready: number; toDownload: number; toAlign: number };
type Show = "active" | "awaiting" | "production" | "done" | "delivered" | "attention" | "all";

const ACTIVE = /await|production|hold|progress/i;
const statusTone = (s: string): Tone => (/await/i.test(s) ? "amber" : /production done|qc/i.test(s) ? "blue" : /deliver/i.test(s) ? "green" : /hold/i.test(s) ? "red" : /production|progress/i.test(s) ? "blue" : "neutral");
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
};
const DRIVE: Record<string, { label: string; tone: Tone }> = {
  ok: { label: "On the drive", tone: "green" },
  missing: { label: "Missing data", tone: "red" },
  noFolder: { label: "Not on the drives", tone: "amber" },
  noIvion: { label: "On the drive", tone: "green" },
  notScanned: { label: "Drives not read", tone: "neutral" },
};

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
  const { data, loading, error } = useSnapshot<ProjectsData>("projects", "/api/projects/list");
  // ?project=804: that project only, its details open.
  const [project, clearProject] = useProjectParam();
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("active");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<ProjectSort>("newest");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [details, setDetails] = useState<string | null>(() => project || null);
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
  }, [data, q, show, status, sort, project]);

  if (loading && !data) return <PageLoading />;
  const count = (f: (p: ProjectListRow) => boolean) => (data ? data.projects.filter(f).length : 0);

  return (
    <PageShell title="Projects" subtitle="Every Tijori project with its team, time tracker, IVION data and project drives. Pick one for the details.">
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
              <Chip active={show === "all"} onClick={() => setShow("all")} count={data.projects.length}>
                All
              </Chip>
            </ChipRow>
          </div>

          <Panel className="overflow-hidden">
            <div className="hidden grid-cols-[5.5rem_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_5rem] gap-3 border-b border-[var(--border)] px-4 py-2.5 text-[11px] text-[var(--faint)] lg:grid">
              <span>Proj #</span>
              <span>Project</span>
              <span>Scope</span>
              <span>Teams</span>
              <span>IVION</span>
              <span>Drives &amp; Revit</span>
              <span className="text-right">Target</span>
            </div>
            {groups.length === 0 && <EmptyState title="No projects match">Change the search or filters.</EmptyState>}
            <ul className="divide-y divide-[var(--border)]">
              {groups.map((g) => (
                <li key={g.no}>
                  <Row p={g.main || g.lead} subs={g.main ? g.subs.length : 0} open={!!open[g.no]} onToggle={g.main && g.subs.length ? () => setOpen((o) => ({ ...o, [g.no]: !o[g.no] })) : undefined} onPick={setDetails} />
                  {(open[g.no] || !g.main) && g.subs.length > 0 && (
                    <ul className="border-t border-[var(--border)] bg-[var(--bg)]">
                      {(g.main ? g.subs : g.subs.slice(1)).map((s) => (
                        <li key={s.no} className="border-b border-[var(--border)] last:border-b-0">
                          <Row p={s} sub onPick={setDetails} />
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        </>
      )}
      <ProjectDetails no={details} ivion={details ? ivion[details] : undefined} onClose={() => setDetails(null)} />
    </PageShell>
  );
}

function Row({ p, subs = 0, sub, open, onToggle, onPick }: { p: ProjectListRow; subs?: number; sub?: boolean; open?: boolean; onToggle?: () => void; onPick: (no: string) => void }) {
  const team = TEAM[p.teams.state] || TEAM.unknown;
  const iv = p.ivion ? IV_STAGE[p.ivion.stage] || IV_STAGE["no data"] : null;
  const dr = p.data ? DRIVE[p.data.state] || DRIVE.notScanned : null;
  const scope = [p.scope.archEmd && `Arch ${p.scope.archEmd}`, p.scope.mepEmd && `MEP ${p.scope.mepEmd}`, p.scope.tier, p.scope.areaSf ? `${Math.round(p.scope.areaSf).toLocaleString("en-US")} SF` : p.scope.areaText].filter(Boolean);
  return (
    <div className={`grid gap-2 px-4 py-3 text-sm lg:grid-cols-[5.5rem_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_5rem] lg:items-center lg:gap-3 ${sub ? "lg:pl-8" : ""}`}>
      <span className="flex items-center gap-1.5">
        {onToggle ? (
          <button type="button" onClick={onToggle} aria-expanded={open} aria-label={open ? "Hide sub-projects" : `Show ${subs} sub-projects`} className="text-[var(--faint)] hover:text-[var(--text)]">
            {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
        ) : (
          <span className="w-[15px]" />
        )}
        <button type="button" onClick={() => onPick(p.no)} className="num font-semibold text-[var(--accent)] hover:underline">
          P{p.no}
        </button>
      </span>
      <button type="button" onClick={() => onPick(p.no)} className="min-w-0 text-left">
        <span className="block truncate font-medium">{p.name || "—"}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--faint)]">
          {p.client && <span className="truncate">{p.client}</span>}
          {p.status && <Pill tone={statusTone(p.status)}>{p.status}</Pill>}
          {subs > 0 && <span>{subs} sub-projects</span>}
        </span>
      </button>
      <Cell label="Scope">{scope.length ? <span className="text-xs text-[var(--muted)]">{scope.join(" · ")}</span> : <span className="text-xs text-[var(--faint)]">—</span>}</Cell>
      <Cell label="Teams">
        <span className="flex flex-col gap-0.5">
          <Pill tone={team.tone}>{team.label}</Pill>
          <span className="text-xs text-[var(--muted)]">
            {p.teams.evaluated ? (p.teams.tracker ? `${p.teams.hours.toLocaleString("en-US")} h${p.teams.issues.length ? ` · ${p.teams.issues[0]}` : p.teams.complete ? " · complete" : ""}` : "No tracker") : "Tracker not due"}
          </span>
        </span>
      </Cell>
      <Cell label="IVION">
        {iv && p.ivion ? (
          <span className="flex flex-col gap-0.5">
            <Pill tone={p.ivion.issues ? "red" : iv.tone}>{p.ivion.issues ? `${p.ivion.issues} to check` : iv.label}</Pill>
            <span className="text-xs text-[var(--muted)]">
              {p.ivion.sites} {p.ivion.sites === 1 ? "site" : "sites"} · {p.ivion.datasets} datasets{p.ivion.live ? ` · ${p.ivion.panoramas.toLocaleString("en-US")} panos live` : ""}
            </span>
          </span>
        ) : (
          <span className="text-xs text-[var(--faint)]">No IVION site</span>
        )}
      </Cell>
      <Cell label="Drives">
        {dr && p.data ? (
          <span className="flex flex-col gap-0.5">
            <Pill tone={dr.tone}>{p.data.state === "missing" ? `${p.data.missing} not on drive` : dr.label}</Pill>
            <span className="text-xs text-[var(--muted)]">
              {p.data.revit ? `Revit ${p.data.revit}` : "Revit —"}
              {p.data.aligned != null ? (p.data.aligned ? " · aligned" : " · not aligned") : ""}
            </span>
          </span>
        ) : (
          <span className="text-xs text-[var(--faint)]">—</span>
        )}
      </Cell>
      <Cell label="Target">
        <span className="num text-xs text-[var(--muted)] lg:block lg:text-right">{fmt(p.target)}</span>
      </Cell>
    </div>
  );
}

// On phones each value gets its label.
function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span className="flex min-w-0 items-start gap-2">
      <span className="w-14 shrink-0 text-xs text-[var(--faint)] lg:hidden">{label}</span>
      <span className="min-w-0">{children}</span>
    </span>
  );
}
