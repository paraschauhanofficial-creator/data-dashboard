"use client";

import { Fragment, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import { PageShell, PageLoading, Panel, EmptyState } from "@/components/ui/Page";
import { SearchBox, Select, inputClass } from "@/components/ui/Controls";
import Pill, { dataTone, ivionView } from "@/components/ui/Pill";
import Modal from "@/components/ui/Modal";
import Name from "@/components/ui/Name";
import { supabase } from "@/lib/supabase";



import {
  Eye,
  Pencil,
  Archive,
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
 const [authLoading, setAuthLoading] = useState(true);

 // Which parent groups are expanded (collapsed by default).
 const [expanded, setExpanded] = useState<Record<string, boolean>>({});

 function toggleGroup(key: string) {
   setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
 }




   useEffect(() => {
  checkAuth();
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



async function handleArchiveProject(projectId: string) {

  const confirmed = window.confirm(
    "Archive this project?"
  );



  if (!confirmed) return;

  const { error } = await supabase
  .from("projects")
  .update({
    archived: true,
  })
  .eq("id", projectId);

  if (error) {
    console.error(error);
    return;
  }

  await fetchProjects();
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

    return matchesSearch && matchesStatus;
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

  const Actions = ({ project }: { project: any }) => (
    <div className="flex items-center justify-end gap-1">
      <button
        onClick={() => router.push(`/projects/${project.id}`)}
        title="View"
        aria-label={`View ${project.project_no}`}
        className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--accent)]"
      >
        <Eye size={16} />
      </button>
      <button
        onClick={() => router.push(`/projects/${project.id}/edit`)}
        title="Edit"
        aria-label={`Edit ${project.project_no}`}
        className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--amber)]"
      >
        <Pencil size={16} />
      </button>
      <button
        onClick={() => handleArchiveProject(project.id)}
        title="Archive"
        aria-label={`Archive ${project.project_no}`}
        className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--red)]"
      >
        <Archive size={16} />
      </button>
    </div>
  );

  const Statuses = ({ project }: { project: any }) => {
    const iv = ivionView(project.ivion_status, project.bundle_saved);
    return (
      <>
        <Pill tone={dataTone(project.data_status)}>{project.data_status || "—"}</Pill>
        <Pill tone={iv.tone}>{iv.label}</Pill>
      </>
    );
  };

  // Desktop row
  const Row = ({ project, isChild }: { project: any; isChild?: boolean }) => {
    const iv = ivionView(project.ivion_status, project.bundle_saved);
    return (
      <tr className={`border-b border-[var(--border)] hover:bg-[var(--surface-2)] ${isChild ? "bg-[var(--bg)]/40" : ""}`}>
        <td className={`num whitespace-nowrap px-4 py-3 font-semibold ${isChild ? "pl-10 font-medium text-[var(--muted)]" : ""}`}>
          {isChild ? project.project_no : `#${project.project_no}`}
        </td>
        <td className="min-w-0 px-4 py-3">
          <Name text={project.project_name} className="font-medium" />
          {!isChild && <Name text={project.client} className="mt-0.5 text-xs text-[var(--muted)]" />}
        </td>
        <td className="whitespace-nowrap px-4 py-3 text-[var(--muted)]">{fmtCreated(project.created_at)}</td>
        <td className="px-4 py-3">
          <Pill tone={dataTone(project.data_status)}>{project.data_status || "—"}</Pill>
        </td>
        <td className="px-4 py-3">
          <Pill tone={iv.tone}>{iv.label}</Pill>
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
      subtitle="Active projects with their data and IVION status."
      action={
        <Button variant="primary" onClick={() => setShowModal(true)}>
          <Plus size={16} />
          Add project
        </Button>
      }
    >
      <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center">
        <SearchBox value={searchTerm} onChange={setSearchTerm} placeholder="Search number, client or name" />
        <div className="grid grid-cols-2 gap-2 md:flex">
          <Select value={statusFilter} onChange={setStatusFilter} label="Data status">
            <option value="all">All data statuses</option>
            <option value="Pending Alignment">Pending Alignment</option>
            <option value="Pending QC">Pending QC</option>
            <option value="Ready for Handover">Ready for Handover</option>
            <option value="Missing Scan">Missing Scan</option>
            <option value="Missing Area">Missing Area</option>
            <option value="Data Slips">Data Slips</option>
          </Select>
          <Select value={sortBy} onChange={setSortBy} label="Sort">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="az">Name A–Z</option>
            <option value="za">Name Z–A</option>
            <option value="projectAsc">Number ascending</option>
            <option value="projectDesc">Number descending</option>
          </Select>
        </div>
        <span className="text-sm text-[var(--faint)] md:ml-auto">
          {filteredProjects.length} project{filteredProjects.length === 1 ? "" : "s"}
        </span>
      </div>

      <Panel className="overflow-hidden">
        {/* Desktop table */}
        <div className="hidden max-h-[70vh] overflow-auto md:block">
          <table className="w-full table-fixed border-collapse text-sm">
            <colgroup>
              <col className="w-[110px]" />
              <col />
              <col className="w-[130px]" />
              <col className="w-[170px]" />
              <col className="w-[160px]" />
              <col className="w-[120px]" />
            </colgroup>
            <thead className="sticky top-0 z-10 bg-[var(--surface-2)]">
              <tr className="text-left text-[11.5px] text-[var(--faint)]">
                <th className="px-4 py-2.5 font-medium">Proj #</th>
                <th className="px-4 py-2.5 font-medium">Project</th>
                <th className="px-4 py-2.5 font-medium">Created</th>
                <th className="px-4 py-2.5 font-medium">Data status</th>
                <th className="px-4 py-2.5 font-medium">IVION status</th>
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
                      <td className="whitespace-nowrap px-4 py-3 text-[var(--muted)]">{fmtCreated(entry.parent.created_at)}</td>
                      <td colSpan={2} className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--accent)]">
                          <Layers size={14} />
                          {entry.children.length} sub-project{entry.children.length === 1 ? "" : "s"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-[var(--faint)]">{isOpen ? "Hide" : "Show"}</td>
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
