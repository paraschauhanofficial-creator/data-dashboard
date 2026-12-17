import { buildTimeTracking, getTijoriStore, getTrackerStore, type ProjectView } from "@/lib/timetracking";
import { buildIvion, ivionByProject, type IvSiteSummary } from "@/lib/ivion";
import { getJobs } from "@/lib/teams-create-store";
import { getMomStore } from "@/lib/mom-store";
import { buildTodo } from "@/lib/todo";
import { buildPipeline } from "@/lib/pipeline";
import { scopeOf, type Scope } from "@/lib/scope";
import type { ProjectTodo } from "@/lib/todo-types";
import type { PipelineItem } from "@/lib/pipeline-types";

// ---------------------------------------------------------------------------
// Search across the dashboard: projects, IVION sites, Teams teams and MOMs.
// ---------------------------------------------------------------------------

export type SearchHit =
  | { kind: "project"; no: string; name: string; client?: string; status?: string; where: string }
  | { kind: "site"; site: string; no?: string; name?: string }
  | { kind: "team"; team: string; no?: string }
  | { kind: "mom"; date: string; fileName?: string; momNo?: string; snippet: string; no?: string };

type Index = {
  projects: { no: string; name: string; client?: string; status?: string; where: string; hay: string }[];
  sites: { site: string; no?: string; name?: string; hay: string }[];
  teams: { team: string; no?: string; hay: string }[];
  moms: { date: string; fileName?: string; momNo?: string; lines: string[] }[];
};

let index: { at: number; body: Index } | null = null;
const low = (s: string) => s.toLowerCase();
const WHERE: Record<string, string> = { active: "Production Tracker", archive: "Archive", projects: "Tijori projects" };

async function buildIndex(): Promise<Index> {
  if (index && Date.now() - index.at < 120_000) return index.body;
  const [tt, iv, tr, mom] = await Promise.all([buildTimeTracking(), buildIvion(), getTrackerStore(), getMomStore()]);
  const names = new Map(tt.projects.map((p) => [p.no, p.name || ""]));
  const body: Index = {
    projects: tt.projects.map((p) => ({
      no: p.no,
      name: p.name || p.no,
      client: p.client,
      status: p.status || p.projectStatus,
      where: WHERE[p.source] || p.source,
      hay: low(`${p.no} ${p.name || ""} ${p.client || ""}`),
    })),
    sites: iv.sites.map((s) => ({ site: s.name, no: s.link?.no, name: s.link?.no ? names.get(s.link.no) : undefined, hay: low(`${s.name} ${s.link?.no || ""}`) })),
    teams: (tr.activeTeams?.names || []).map((t) => {
      const m = /^\s*P\s*-?\s*(\d+(?:-\d+(?=\s*-|\s*$))?)/i.exec(t);
      return { team: t, no: m ? m[1] : undefined, hay: low(t) };
    }),
    moms: Object.values(mom.days)
      .filter((d) => d.fileName)
      .map((d) => ({
        date: d.date,
        fileName: d.fileName,
        momNo: d.momNo,
        lines: [...(d.tasks || []).map((t) => `${t.title}: ${t.text}`), ...(d.notes || []).map((n) => `${n.title}: ${n.text}`)],
      })),
  };
  index = { at: Date.now(), body };
  return body;
}

export async function search(qIn: string): Promise<SearchHit[]> {
  const q = low(qIn.trim()).slice(0, 80);
  if (q.length < 2) return [];
  const words = q.split(/\s+/).filter(Boolean);
  const all = (hay: string) => words.every((w) => hay.includes(w));
  const ix = await buildIndex();

  const projects = ix.projects
    .filter((p) => all(p.hay))
    .sort((a, b) => {
      const score = (p: (typeof a)) => (p.no.toLowerCase() === q ? 0 : p.no.toLowerCase().startsWith(q) ? 1 : p.where === "Production Tracker" ? 2 : 3);
      return score(a) - score(b) || a.no.localeCompare(b.no, undefined, { numeric: true });
    })
    .slice(0, 8)
    .map(({ hay: _h, ...p }) => ({ kind: "project" as const, ...p }));
  const sites = ix.sites.filter((s) => all(s.hay)).slice(0, 5).map(({ hay: _h, ...s }) => ({ kind: "site" as const, ...s }));
  const teams = ix.teams.filter((t) => all(t.hay)).slice(0, 5).map(({ hay: _h, ...t }) => ({ kind: "team" as const, ...t }));
  const moms: SearchHit[] = [];
  for (const d of ix.moms.sort((a, b) => b.date.localeCompare(a.date))) {
    const line = d.lines.find((l) => all(low(l)));
    if (!line) continue;
    const no = /\b(\d{3,4}(?:-\d+)?)\b/.exec(line)?.[1];
    moms.push({ kind: "mom", date: d.date, fileName: d.fileName, momNo: d.momNo, snippet: line.slice(0, 160), no });
    if (moms.length >= 5) break;
  }
  return [...projects, ...sites, ...teams, ...moms];
}

// ---------------------------------------------------------------------------
// Everything about one project, for the project page.
// ---------------------------------------------------------------------------

export type ProjectPage = {
  project: ProjectView;
  parent?: { no: string; name?: string };
  subs: { no: string; name?: string; status?: string; stage?: PipelineItem["stage"]; target?: string }[];
  scope: Scope;
  checks?: ProjectTodo;
  pipeline?: PipelineItem;
  sites: (IvSiteSummary & { no: string })[];
  teamJobs: { id: string; teamName: string; status: string; updatedAt: string; failed: string[] }[];
  moms: { date: string; fileName?: string; momNo?: string; orgUrl?: string; lines: string[] }[];
};

export async function projectPage(no: string): Promise<ProjectPage | null> {
  const [tt, tj, todo, pipe, ivion, jobs, mom] = await Promise.all([
    buildTimeTracking(),
    getTijoriStore(),
    buildTodo(),
    buildPipeline(),
    ivionByProject().catch(() => ({}) as Record<string, IvSiteSummary[]>),
    getJobs().catch(() => []),
    getMomStore(),
  ]);
  const p = tt.projects.find((x) => x.no === no);
  if (!p) return null;
  const parentNo = p.parent || (no.includes("-") ? no.split("-")[0] : undefined);
  const parent = parentNo && parentNo !== no ? tt.projects.find((x) => x.no === parentNo) : undefined;
  const subs = tt.projects
    .filter((x) => x.parent === no || (x.no !== no && x.no.startsWith(no + "-")))
    .map((x) => {
      const pi = pipe.items.find((i) => i.no === x.no);
      return { no: x.no, name: x.name, status: x.status, stage: pi?.stage, target: x.target };
    })
    .sort((a, b) => a.no.localeCompare(b.no, undefined, { numeric: true }));

  const nos = [no, ...subs.map((s) => s.no)];
  const sites = nos.flatMap((n) => (ivion[n] || []).map((s) => ({ ...s, no: n })));
  const teamJobs = jobs
    .filter((j) => j.no === no || j.no === parentNo)
    .map((j) => ({ id: j.id, teamName: j.teamName, status: j.status, updatedAt: j.updatedAt, failed: (j.result?.failed || []).filter((f) => j.no === no || f.includes(no)) }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 5);

  // MOMs that mention the project's number or name.
  const name = (p.name || "").toLowerCase();
  const numRe = new RegExp(`(^|[^\\d-])${no.replace(/[-]/g, "\\-")}(?![\\d])`);
  const moms = Object.values(mom.days)
    .filter((d) => d.fileName)
    .map((d) => {
      const lines = [...(d.tasks || []).map((t) => `${t.title}: ${t.text}`), ...(d.notes || []).map((n) => `${n.title}: ${n.text}`)].filter(
        (l) => numRe.test(l) || (name.length > 5 && l.toLowerCase().includes(name))
      );
      return { date: d.date, fileName: d.fileName, momNo: d.momNo, orgUrl: d.orgUrl, lines: lines.slice(0, 4).map((l) => l.slice(0, 220)) };
    })
    .filter((d) => d.lines.length)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8);

  return {
    project: p,
    parent: parent ? { no: parent.no, name: parent.name } : undefined,
    subs,
    scope: scopeOf(p, tj.details[p.no]),
    checks: todo.projects.find((x) => x.no === no),
    pipeline: pipe.items.find((i) => i.no === no),
    sites,
    teamJobs,
    moms,
  };
}
