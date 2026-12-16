"use client";

import { Fragment, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import { PageShell, PageLoading, Panel, EmptyState } from "@/components/ui/Page";
import { Chip, ChipRow, SearchBox, Select, inputClass } from "@/components/ui/Controls";
import Pill, { dataTone, ivionView } from "@/components/ui/Pill";
import Modal from "@/components/ui/Modal";
import Name from "@/components/ui/Name";
import { supabase } from "@/lib/supabase";
import ProjectDetails from "@/components/ProjectDetails";
import { authFetch } from "@/lib/auth-fetch";



import {
  Eye,
  ChevronRight,
  ChevronDown,
  Layers,
  Plus,
} from "lucide-react";

// A Tijori sub-project is numbered like "769-1", "769-2".
// The part before the first dash ("769") is the parent.
function parentKeyOf(projectNo: string): string | null {
  const no = String(projectNo || "");
  const i = no.indexOf("-");
  return i > 0 ? no.slice(0, i) : null;
}

// The sub-project number after the dash (for nicer sorting / display).
function subPartOf(projectNo: string): string {
  const no = String(projectNo || "");
  const i = no.indexOf("-");
  return i > 0 ? no.slice(i + 1) : "";
}

export default function ProjectsPage() {
    const router = useRouter();
    const [showModal, setShowModal] = useState(false);

    const [projects, setProjects] = useState<any[]>([]);


    const [projectNo, setProjectNo] = useState("");
    const [client, setClient] = useState("");
    const [projectName, setProjectName] = useState("");
    const [searchTerm, setSearchTerm] = useState("");

    const [sortBy, setSortBy] = useState("newest");
 const [statusFilter, setStatusFilter] = useState("all");
 // Live IVION state of each project's sites (read by SyncHub), and a filter on it.
 const [ivion, setIvion] = useState<Record<string, IvSum[]>>({});
 // Arch / MEP EMD, Tier, Area SF and man-hours per project (Tijori + Time Tracker).
 const [scope, setScope] = useState<Record<string, Scope>>({});
 const [ivionFilter, setIvionFilter] = useState("all");
 const [clientFilter, setClientFilter] = useState("");
 // The project whose Tijori details are open in the side panel.
 const [details, setDetails] = useState<any | null>(null);
 const [createdFilter, setCreatedFilter] = useState("all");
 const [authLoading, setAuthLoading] = useState(true);

 // Which parent groups are expanded (collapsed by default).
 const [expanded, setExpanded] = useState<Record<string, boolean>>({});

 function toggleGroup(key: string) {
   setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
 }




   useEffect(() => {
  checkAuth();
}, []);

  useEffect(() => {
    const get = async () => {
      const res = await authFetch("/api/ivion/projects").catch(() => null);
      if (res && res.ok) setIvion((await res.json()).projects || {});
      const sc = await authFetch("/api/projects/scope").catch(() => null);
      if (sc && sc.ok) setScope((await sc.json()).projects || {});
    };
    get();
    const id = setInterval(() => document.visibilityState === "visible" && get(), 120_000);
    return () => clearInterval(id);
  }, []);




async function checkAuth() {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    router.push("/login");
    return;
  }

  await fetchProjects();
  setAuthLoading(false);
}



    async function fetchProjects() {
    const { data, error } = await supabase
    .from("projects")
    .select("*")
    .eq("archived", false)
    .order("created_at", { ascending: false });

    if (error) {
    console.error(error);
    return;
  }

  setProjects(data || []);
}




    const handleCreateProject = async () => {
  if (!projectNo || !client || !projectName) return;

  const { error } = await supabase
    .from("projects")
    .insert([
      {
  project_no: projectNo,
  client,
  project_name: projectName,
  data_status: "Pending Alignment",
  ivion_status: "Incoming",
  bundle_saved: false,
  archived: false,
    },
    ]);

  if (error) {
    console.error(error);
    return;
  }

  await fetchProjects();

  setProjectNo("");
  setClient("");
  setProjectName("");
  setShowModal(false);
};






const ivionOf = (no: string): IvSum[] => ivion[no] || [];

// Each filter as a test, so the chips can show how many each would leave.
const ivionTest = (project: any, f: string) => {
  const iv = ivionOf(project.project_no);
  return (
    f === "all" ||
    (f === "none" && !iv.length) ||
    (f === "live" && iv.some((x) => x.live === "live")) ||
    (f === "unloaded" && iv.some((x) => x.live === "unloaded")) ||
    (f === "processing" && iv.some((x) => x.processing > 0)) ||
    (f === "ready" && iv.some((x) => x.ready > 0)) ||
    (f === "waiting" && iv.some((x) => x.toDownload + x.toAlign > 0))
  );
};
const createdTest = (project: any) => {
  if (createdFilter === "all") return true;
  const t = new Date(project.created_at).getTime();
  if (!Number.isFinite(t)) return false;
  if (createdFilter === "year") return new Date(t).getFullYear() === new Date().getFullYear();
  return Date.now() - t < Number(createdFilter) * 86400000;
};
const baseTest = (project: any) =>
  (!searchTerm ||
    project.project_no?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    project.client?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    project.project_name?.toLowerCase().includes(searchTerm.toLowerCase())) &&
  (!clientFilter || project.client === clientFilter) &&
  createdTest(project);
const dataCount = (st: string) => projects.filter((p: any) => baseTest(p) && ivionTest(p, ivionFilter) && (st === "all" || p.data_status === st)).length;
const ivionCount = (f: string) => projects.filter((p: any) => baseTest(p) && (statusFilter === "all" || p.data_status === statusFilter) && ivionTest(p, f)).length;
const clientList = [...new Set(projects.map((p: any) => p.client).filter(Boolean))].sort() as string[];
const dataStatuses = [...new Set(projects.map((p: any) => p.data_status).filter(Boolean))].sort() as string[];
const anyFilter = !!searchTerm || statusFilter !== "all" || ivionFilter !== "all" || !!clientFilter || createdFilter !== "all";
function closeDetails() {
  setDetails(null);
}
function clearFilters() {
  setSearchTerm("");
  setStatusFilter("all");
  setIvionFilter("all");
  setClientFilter("");
  setCreatedFilter("all");
}

const filteredProjects = [...projects]
  .filter((project: any) => {
    const matchesSearch =
      project.project_no?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      project.client?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      project.project_name?.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus =
      statusFilter === "all" ||
      project.data_status === statusFilter;

    return matchesSearch && matchesStatus && ivionTest(project, ivionFilter) && (!clientFilter || project.client === clientFilter) && createdTest(project);
  })
  .sort((a: any, b: any) => {
    switch (sortBy) {
      case "az":
        return a.project_name.localeCompare(b.project_name);

      case "za":
        return b.project_name.localeCompare(a.project_name);

      case "projectAsc":
        return a.project_no.localeCompare(b.project_no);

      case "projectDesc":
        return b.project_no.localeCompare(a.project_no);

      case "oldest":
        return (
          new Date(a.created_at).getTime() -
          new Date(b.created_at).getTime()
        );

      case "panos":
        return ivionOf(b.project_no).reduce((x, y) => x + y.panoramas, 0) - ivionOf(a.project_no).reduce((x, y) => x + y.panoramas, 0);

      case "waiting": {
        const w = (no: string) => ivionOf(no).reduce((x, y) => x + y.processing * 100 + y.ready * 10 + y.toDownload + y.toAlign, 0);
        return w(b.project_no) - w(a.project_no);
      }

      case "newest":
      default:
        return (
          new Date(b.created_at).getTime() -
          new Date(a.created_at).getTime()
        );
    }
  });


// Build the top-level list: standalone projects and parent groups.
// Order follows the sorted/filtered list (first appearance wins).
type TopLevel =
  | { type: "single"; project: any }
  | { type: "group"; key: string; parent: any; children: any[] };

// Which numbers are parents (something references them as "<no>-x")?
const childrenByParent: Record<string, any[]> = {};
for (const p of filteredProjects) {
  const pk = parentKeyOf(p.project_no);
  if (pk) (childrenByParent[pk] = childrenByParent[pk] || []).push(p);
}

const byNo: Record<string, any> = {};
for (const p of filteredProjects) byNo[p.project_no] = p;

const topLevel: TopLevel[] = [];
const groupIndex: Record<string, number> = {};

for (const p of filteredProjects) {
  const pk = parentKeyOf(p.project_no);

  if (pk) {
    // This is a sub-project; make sure its group exists, in first-seen order.
    if (groupIndex[pk] === undefined) {
      groupIndex[pk] = topLevel.length;
      topLevel.push({
        type: "group",
        key: pk,
        parent: byNo[pk] || {
          project_no: pk,
          client: p.client,
          project_name: "",
          synthesized: true,
        },
        children: [],
      });
    }
    (topLevel[groupIndex[pk]] as any).children.push(p);
    continue;
  }

  // No dash: either a parent that has children, or a standalone project.
  if (childrenByParent[p.project_no]) {
    if (groupIndex[p.project_no] === undefined) {
      groupIndex[p.project_no] = topLevel.length;
      topLevel.push({ type: "group", key: p.project_no, parent: p, children: [] });
    } else {
      (topLevel[groupIndex[p.project_no]] as any).parent = p;
    }
    continue;
  }

  topLevel.push({ type: "single", project: p });
}

// Sort each group's children by their sub-number (numeric when possible).
for (const entry of topLevel) {
  if (entry.type === "group") {
    entry.children.sort((a: any, b: any) => {
      const na = Number(subPartOf(a.project_no));
      const nb = Number(subPartOf(b.project_no));
      if (!isNaN(na) && !isNaN(nb)) return na - nb;
      return subPartOf(a.project_no).localeCompare(subPartOf(b.project_no));
    });
  }
}


  if (authLoading) return <PageLoading />;

  const fmtCreated = (d?: string) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");

  // One action for now: the project's details from Tijori.
  const Actions = ({ project }: { project: any }) => (
    <div className="flex items-center justify-end">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setDetails(project);
        }}
        aria-label={`Details of ${project.project_no}`}
        className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--accent)]"
      >
        <Eye size={15} />
        Details
      </button>
    </div>
  );

  const Statuses = ({ project }: { project: any }) => (
    <>
      <Pill tone={dataTone(project.data_status)}>{project.data_status || "—"}</Pill>
      <IvionCell sites={ivion[project.project_no]} manual={project} />
    </>
  );

  // Desktop row
  const Row = ({ project, isChild }: { project: any; isChild?: boolean }) => {
    return (
      <tr className={`border-b border-[var(--border)] hover:bg-[var(--surface-2)] ${isChild ? "bg-[var(--bg)]/40" : ""}`}>
        <td className={`num whitespace-nowrap px-4 py-3 font-semibold ${isChild ? "pl-10 font-medium text-[var(--muted)]" : ""}`}>
          {isChild ? project.project_no : `#${project.project_no}`}
        </td>
        <td className="min-w-0 px-4 py-3">
          <Name text={project.project_name} className="font-medium" />
          {!isChild && <Name text={project.client} className="mt-0.5 text-xs text-[var(--muted)]" />}
        </td>
        <ScopeCells s={scope[project.project_no]} />
        <td className="whitespace-nowrap px-4 py-3 text-[var(--muted)]">{fmtCreated(project.created_at)}</td>
        <td className="px-4 py-3">
          <Pill tone={dataTone(project.data_status)}>{project.data_status || "—"}</Pill>
        </td>
        <td className="px-4 py-3">
          <IvionCell sites={ivion[project.project_no]} manual={project} />
        </td>
        <td className="px-4 py-3">
          <Actions project={project} />
        </td>
      </tr>
    );
  };

  // Phone card
  const CardItem = ({ project, isChild }: { project: any; isChild?: boolean }) => (
    <div className={`border-b border-[var(--border)] px-4 py-3 ${isChild ? "bg-[var(--bg)]/40 pl-8" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="num text-sm font-semibold">{isChild ? project.project_no : `#${project.project_no}`}</div>
          <Name text={project.project_name} className="mt-0.5 font-medium" />
          {!isChild && <Name text={project.client} className="mt-0.5 text-xs text-[var(--muted)]" />}
        </div>
        <Actions project={project} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Statuses project={project} />
        <span className="ml-auto text-xs text-[var(--faint)]">{fmtCreated(project.created_at)}</span>
      </div>
    </div>
  );

  const groupLabel = (entry: any) =>
    entry.parent.project_name || (entry.parent.synthesized ? "Project group" : "");

  return (
    <PageShell
      title="Projects"
      subtitle="Active projects with their data status and their live IVION state (read by SyncHub). Revit alignment status links in later, with the Data page."
      action={
        <Button variant="primary" onClick={() => setShowModal(true)}>
          <Plus size={16} />
          Add project
        </Button>
      }
    >
      <div className="mb-4 space-y-3">
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <SearchBox value={searchTerm} onChange={setSearchTerm} placeholder="Search number, client or name" />
          <div className="grid grid-cols-2 gap-2 md:flex">
            <Select value={clientFilter} onChange={setClientFilter} label="Client">
              <option value="">All clients</option>
              {clientList.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
            <Select value={createdFilter} onChange={setCreatedFilter} label="Created">
              <option value="all">Created any time</option>
              <option value="7">Created in the last 7 days</option>
              <option value="30">Created in the last 30 days</option>
              <option value="90">Created in the last 90 days</option>
              <option value="year">Created this year</option>
            </Select>
            <Select value={sortBy} onChange={setSortBy} label="Sort">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="az">Name A–Z</option>
              <option value="za">Name Z–A</option>
              <option value="projectAsc">Number ascending</option>
              <option value="projectDesc">Number descending</option>
              <option value="panos">Most panoramas live in IVION</option>
              <option value="waiting">Most waiting in IVION</option>
            </Select>
          </div>
          <span className="flex items-center gap-3 text-sm text-[var(--faint)] md:ml-auto">
            {filteredProjects.length === projects.length ? `${projects.length} projects` : `${filteredProjects.length} of ${projects.length} projects`}
            {anyFilter && (
              <button type="button" onClick={clearFilters} className="text-xs text-[var(--accent)] hover:underline">
                Clear filters
              </button>
            )}
          </span>
        </div>

        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-4">
          <span className="w-24 shrink-0 text-xs text-[var(--faint)]">IVION</span>
          <ChipRow>
            {([
              ["all", "All"],
              ["live", "Live"],
              ["unloaded", "Unloaded"],
              ["processing", "Processing now"],
              ["ready", "Ready for processing"],
              ["waiting", "To download / align"],
              ["none", "Not on IVION"],
            ] as const).map(([f, label]) => (
              <Chip key={f} active={ivionFilter === f} onClick={() => setIvionFilter(f)} count={ivionCount(f)} tone={f === "ready" ? "red" : "accent"}>
                {label}
              </Chip>
            ))}
          </ChipRow>
        </div>

        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-4">
          <span className="w-24 shrink-0 text-xs text-[var(--faint)]">Data status</span>
          <ChipRow>
            <Chip active={statusFilter === "all"} onClick={() => setStatusFilter("all")} count={dataCount("all")}>
              All
            </Chip>
            {dataStatuses.map((st) => (
              <Chip key={st} active={statusFilter === st} onClick={() => setStatusFilter(st)} count={dataCount(st)}>
                {st}
              </Chip>
            ))}
          </ChipRow>
        </div>
      </div>

      <Panel className="overflow-hidden">
        {/* Desktop table */}
        <div className="hidden max-h-[70vh] overflow-auto md:block">
          <table className="w-full table-fixed border-collapse text-sm">
            <colgroup>
              <col className="w-[110px]" />
              <col />
              <col className="w-[110px]" />
              <col className="w-[110px]" />
              <col className="w-[90px]" />
              <col className="w-[100px]" />
              <col className="w-[90px]" />
              <col className="w-[130px]" />
              <col className="w-[170px]" />
              <col className="w-[230px]" />
              <col className="w-[120px]" />
            </colgroup>
            <thead className="sticky top-0 z-10 bg-[var(--surface-2)]">
              <tr className="text-left text-[11.5px] text-[var(--faint)]">
                <th className="px-4 py-2.5 font-medium">Proj #</th>
                <th className="px-4 py-2.5 font-medium">Project</th>
                <th className="px-3 py-2.5 font-medium">Arch EMD</th>
                <th className="px-3 py-2.5 font-medium">MEP EMD</th>
                <th className="px-3 py-2.5 font-medium">Tier</th>
                <th className="px-3 py-2.5 text-right font-medium">Area SF</th>
                <th className="px-3 py-2.5 text-right font-medium">Man-hours</th>
                <th className="px-4 py-2.5 font-medium">Created</th>
                <th className="px-4 py-2.5 font-medium">Data status</th>
                <th className="px-4 py-2.5 font-medium">IVION (live)</th>
                <th className="px-4 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {topLevel.map((entry, index) => {
                if (entry.type === "single") return <Row key={`s-${index}`} project={entry.project} />;
                const isOpen = !!expanded[entry.key];
                return (
                  <Fragment key={`g-${entry.key}`}>
                    <tr
                      onClick={() => toggleGroup(entry.key)}
                      className="cursor-pointer border-b border-[var(--border)] hover:bg-[var(--surface-2)]"
                    >
                      <td className="num whitespace-nowrap px-4 py-3 font-semibold">
                        <span className="inline-flex items-center gap-1.5">
                          {isOpen ? <ChevronDown size={14} className="text-[var(--accent)]" /> : <ChevronRight size={14} className="text-[var(--accent)]" />}
                          #{entry.parent.project_no}
                        </span>
                      </td>
                      <td className="min-w-0 px-4 py-3">
                        <Name text={groupLabel(entry)} className="font-medium" />
                        <Name text={entry.parent.client} className="mt-0.5 text-xs text-[var(--muted)]" />
                      </td>
                      <ScopeCells s={groupScope([entry.parent, ...entry.children].map((c: any) => scope[c.project_no]))} group />
                      <td className="whitespace-nowrap px-4 py-3 text-[var(--muted)]">{fmtCreated(entry.parent.created_at)}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--accent)]">
                          <Layers size={14} />
                          {entry.children.length} sub-project{entry.children.length === 1 ? "" : "s"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <IvionGroup sites={[entry.parent, ...entry.children].flatMap((c: any) => ivion[c.project_no] || [])} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {!entry.parent.synthesized && <Actions project={entry.parent} />}
                          <span className="w-9 text-right text-xs text-[var(--faint)]">{isOpen ? "Hide" : "Show"}</span>
                        </div>
                      </td>
                    </tr>
                    {isOpen && entry.children.map((child: any, ci: number) => <Row key={`c-${entry.key}-${ci}`} project={child} isChild />)}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {topLevel.length === 0 && <EmptyState title="No projects match">Change the search or filters.</EmptyState>}
        </div>

        {/* Phone list */}
        <div className="md:hidden">
          {topLevel.map((entry, index) => {
            if (entry.type === "single") return <CardItem key={`m-${index}`} project={entry.project} />;
            const isOpen = !!expanded[entry.key];
            return (
              <div key={`mg-${entry.key}`}>
                <button
                  onClick={() => toggleGroup(entry.key)}
                  className="flex w-full items-start gap-2 border-b border-[var(--border)] px-4 py-3 text-left"
                >
                  {isOpen ? <ChevronDown size={16} className="mt-0.5 shrink-0 text-[var(--accent)]" /> : <ChevronRight size={16} className="mt-0.5 shrink-0 text-[var(--accent)]" />}
                  <span className="min-w-0 flex-1">
                    <span className="num block text-sm font-semibold">#{entry.parent.project_no}</span>
                    <Name text={groupLabel(entry)} className="mt-0.5 font-medium" />
                    <span className="mt-1 block text-xs text-[var(--accent)]">
                      {entry.children.length} sub-project{entry.children.length === 1 ? "" : "s"}
                    </span>
                  </span>
                </button>
                {isOpen && entry.children.map((child: any, ci: number) => <CardItem key={`mc-${entry.key}-${ci}`} project={child} isChild />)}
              </div>
            );
          })}
          {topLevel.length === 0 && <EmptyState title="No projects match">Change the search or filters.</EmptyState>}
        </div>
      </Panel>

      <ProjectDetails
        no={details ? details.project_no : null}
        fallback={details || undefined}
        ivion={details ? ivion[details.project_no] : undefined}
        onClose={closeDetails}
      />

      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title="Add project"
        subtitle="Create a new project in the pipeline."
        footer={
          <>
            <Button onClick={() => setShowModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleCreateProject}>
              Create project
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <input value={projectNo} onChange={(e) => setProjectNo(e.target.value)} placeholder="Project number" className={inputClass} />
          <input value={client} onChange={(e) => setClient(e.target.value)} placeholder="Client name" className={inputClass} />
          <input value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="Project name" className={inputClass} />
        </div>
      </Modal>
    </PageShell>
  );
}

// ---------------------------------------------------------------------------
// The live IVION state of a project's sites (from SyncHub's reads): live or
// unloaded, and what is processing or waiting. Opens the site on the IVION
// page. Projects without an IVION site keep their manual status, greyed.

type IvSum = { site: string; live: string; panoramas: number; storage: string; processing: number; uploading: number; ready: number; toDownload: number; toAlign: number };

// Scope from Tijori and the Time Tracker (see /api/projects/scope).
type Scope = { archEmd?: string; mepEmd?: string; tier?: string; areaSf?: number | null; areaText?: string; hours?: number };

const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

// A main project with sub-projects: area and man-hours added up; EMD and tier
// only when all of them agree.
function groupScope(list: (Scope | undefined)[]): Scope | undefined {
  const all = list.filter(Boolean) as Scope[];
  if (!all.length) return undefined;
  const same = (k: "archEmd" | "mepEmd" | "tier") => {
    const v = [...new Set(all.map((x) => x[k]).filter(Boolean))];
    return v.length === 1 ? v[0] : v.length > 1 ? "Mixed" : undefined;
  };
  const area = all.reduce((n, x) => n + (x.areaSf || 0), 0);
  const hours = all.reduce((n, x) => n + (x.hours || 0), 0);
  return { archEmd: same("archEmd"), mepEmd: same("mepEmd"), tier: same("tier"), areaSf: area || null, hours: hours || undefined };
}

function ScopeCells({ s, group }: { s?: Scope; group?: boolean }) {
  const dash = <span className="text-[var(--faint)]">—</span>;
  const text = (v?: string) => (v ? <span className="block truncate" title={v}>{v}</span> : dash);
  return (
    <>
      <td className="px-3 py-3 text-xs text-[var(--muted)]">{text(s?.archEmd)}</td>
      <td className="px-3 py-3 text-xs text-[var(--muted)]">{text(s?.mepEmd)}</td>
      <td className="px-3 py-3 text-xs text-[var(--muted)]">{text(s?.tier)}</td>
      <td className="num whitespace-nowrap px-3 py-3 text-right text-xs" title={group ? "Total of its sub-projects" : s?.areaText ? "Approximate area from Tijori (no Area SF in the Time Tracker)" : undefined}>
        {s?.areaSf ? nf.format(s.areaSf) : s?.areaText ? <span className="text-[var(--faint)]">~{s.areaText}</span> : dash}
      </td>
      <td className="num whitespace-nowrap px-3 py-3 text-right text-xs" title={group ? "Total of its sub-projects" : undefined}>
        {s?.hours ? nf.format(s.hours) : dash}
      </td>
    </>
  );
}

function IvionCell({ sites, manual }: { sites?: IvSum[]; manual: any }) {
  if (!sites || !sites.length) {
    const iv = ivionView(manual.ivion_status, manual.bundle_saved);
    return (
      <span className="flex flex-col items-start gap-0.5" title="No IVION site linked to this project">
        <span className="text-xs text-[var(--faint)]">Not on IVION</span>
        {manual.ivion_status && <span className="text-[10px] text-[var(--faint)]">set by hand: {iv.label}</span>}
      </span>
    );
  }
  return (
    <span className="flex flex-col items-start gap-1">
      {sites.map((x) => {
        const waiting = [
          x.processing ? `${x.processing} processing` : "",
          x.ready ? `${x.ready} ready for processing` : "",
          x.toDownload ? `${x.toDownload} to download & align` : "",
          x.toAlign ? `${x.toAlign} to align` : "",
        ].filter(Boolean);
        return (
          <a key={x.site} href={`/ivion?site=${encodeURIComponent(x.site)}`} title={`IVION site: ${x.site}`} className="group flex max-w-full flex-col items-start">
            <span className="flex items-center gap-1.5">
              {x.live === "live" ? <Pill tone="green">Live</Pill> : x.live === "unloaded" ? <Pill tone="amber">Unloaded</Pill> : x.live === "empty" ? <Pill tone="neutral">Empty</Pill> : <Pill tone="neutral">On IVION</Pill>}
              {x.processing > 0 && <Pill tone="amber">Processing</Pill>}
            </span>
            <span className="mt-0.5 max-w-full truncate text-[11px] text-[var(--muted)] group-hover:text-[var(--text)]">
              {x.live === "live" ? `${x.panoramas.toLocaleString("en-US")} panos · ${x.storage}` : x.storage ? `${x.storage} stored` : x.site}
              {waiting.length ? ` · ${waiting.join(" · ")}` : ""}
            </span>
          </a>
        );
      })}
    </span>
  );
}

// A project with sub-projects: how many of their sites are live / unloaded.
function IvionGroup({ sites }: { sites: IvSum[] }) {
  if (!sites.length) return <span className="text-xs text-[var(--faint)]">Not on IVION</span>;
  const live = sites.filter((x) => x.live === "live").length;
  const unloaded = sites.filter((x) => x.live === "unloaded").length;
  const proc = sites.reduce((a, x) => a + x.processing, 0);
  const wait = sites.reduce((a, x) => a + x.ready + x.toDownload + x.toAlign, 0);
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs">
      {live > 0 && <Pill tone="green">{live} live</Pill>}
      {unloaded > 0 && <Pill tone="amber">{unloaded} unloaded</Pill>}
      {proc > 0 && <Pill tone="amber">{proc} processing</Pill>}
      {wait > 0 && <span className="text-[var(--muted)]">{wait} waiting</span>}
    </span>
  );
}
