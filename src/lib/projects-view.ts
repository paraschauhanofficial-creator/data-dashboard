import { getTijoriStore, type ProjectView } from "@/lib/timetracking";
import { scopeOf, type Scope } from "@/lib/scope";

// The Projects page (saved result "projects"): every Tijori project, linked to
// what the other pages know about it, so everything agrees:
//   Teams        team in Teams, time tracker, hours, gaps   (Time Tracking result)
//   IVION        sites, datasets, stage                      (IVION result)
//   Data         on the drives, missing data, Revit check    (Data result)
// It is built after those results in the same rebuild, from their saved copies.

export type ProjectListRow = {
  no: string;
  main: string; // main number ("769" for "769-21")
  name: string;
  client: string;
  status: string;
  added: string;
  target: string;
  category: string;
  inTracker: boolean; // on the Production Tracker (active)
  scope: Scope;
  teams: { state: string; name?: string; tracker: boolean; hours: number; issues: string[]; complete: boolean; evaluated: boolean };
  ivion: { sites: number; live: number; panoramas: number; datasets: number; stage: string; issues: number } | null;
  data: { state: string; files: number; missing: number; folders: string[]; revit?: string; aligned?: boolean } | null;
};
export type ProjectsData = { updatedAt: string; projects: ProjectListRow[]; statuses: string[] };

type TtP = {
  no: string;
  name?: string;
  client?: string;
  status?: string;
  projectStatus?: string;
  added?: string;
  target?: string;
  category?: string;
  source?: string;
  parent?: string;
  teamState: string;
  teamName?: string;
  tracker?: unknown;
  totalHours: number;
  issues: string[];
  complete: boolean;
  evaluated: boolean;
};
type IvSiteV = { live: string; panoramas: number; datasets: unknown[]; issues: string[] };
type IvP = { no: string; stage: string; counts: { total: number }; sites: IvSiteV[]; subs: IvP[] };
type DataP = { no: string; folders: string[]; unit: { state: string; files: number; missing: unknown[]; check?: { revit?: string; aligned?: boolean } } };

export async function buildProjects(): Promise<ProjectsData> {
  const { readOrBuild: readSnapshot } = await import("@/lib/snapshots");
  const [tj, tt, iv, dv] = await Promise.all([
    getTijoriStore(),
    readSnapshot<{ projects: TtP[] }>("timetracking"),
    readSnapshot<{ projects: IvP[] }>("ivion"),
    readSnapshot<{ projects: DataP[] }>("data"),
  ]);
  const ivBy = new Map<string, IvP>();
  for (const p of iv?.projects || []) {
    ivBy.set(p.no, p);
    for (const s of p.subs || []) ivBy.set(s.no, s);
  }
  const dvBy = new Map((dv?.projects || []).map((p) => [p.no, p]));
  const inTracker = new Set(tj.rows.map((r) => r.no));
  const details = tj.details || {};

  const rows: ProjectListRow[] = (tt?.projects || []).map((p) => {
    const i = ivBy.get(p.no);
    const d = dvBy.get(p.no);
    const sites = i ? i.sites : [];
    return {
      no: p.no,
      main: p.no.split(/[-.]/)[0],
      name: p.name || "",
      client: p.client || "",
      status: p.status || p.projectStatus || "",
      added: p.added || "",
      target: p.target || "",
      category: p.category || "",
      inTracker: inTracker.has(p.no),
      scope: scopeOf(p as unknown as ProjectView, details[p.no]),
      teams: { state: p.teamState, name: p.teamName, tracker: !!p.tracker, hours: Math.round(p.totalHours || 0), issues: p.issues || [], complete: p.complete, evaluated: p.evaluated },
      ivion: i
        ? {
            sites: sites.length,
            live: sites.filter((s) => s.live === "live").length,
            panoramas: sites.reduce((a, s) => a + (s.panoramas || 0), 0),
            datasets: i.counts.total,
            stage: i.stage,
            issues: sites.reduce((a, s) => a + s.issues.length, 0),
          }
        : null,
      data: d ? { state: d.unit.state, files: d.unit.files, missing: d.unit.missing.length, folders: d.folders, revit: d.unit.check?.revit, aligned: d.unit.check?.aligned } : null,
    };
  });
  return {
    updatedAt: new Date().toISOString(),
    projects: rows,
    statuses: [...new Set(rows.map((r) => r.status).filter(Boolean))].sort(),
  };
}
