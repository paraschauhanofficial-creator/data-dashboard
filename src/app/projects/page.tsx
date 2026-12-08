"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import Navbar from "@/components/Navbar";
import HeaderActions from "@/components/HeaderActions";
import { supabase } from "@/lib/supabase";



import {
  Eye,
  Pencil,
  Archive,
  ChevronRight,
  ChevronDown,
  Layers,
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


  if (authLoading) {
  return (
    <main className="min-h-screen bg-[var(--bg)] flex items-center justify-center text-[var(--text)]">
      Loading...
    </main>
  );
}


// One data/project row (used for standalone projects and for sub-projects).
const ProjectRow = ({ project, isChild }: { project: any; isChild?: boolean }) => (
  <div
    className={`min-w-[1000px] grid grid-cols-8 gap-4 px-6 py-4 items-center border-b border-[var(--border)] hover:bg-[var(--surface-2)] transition-all ${
      isChild ? "bg-[var(--surface-2)] border-l-2 border-l-[var(--accent)]/40" : ""
    }`}
  >
    <div className={`font-medium ${isChild ? "pl-6 text-[var(--muted)]" : ""}`}>
      {project.project_no}
    </div>

    <div className="text-[var(--muted)]">{project.client}</div>

    <div className="col-span-2">{project.project_name}</div>

    <div className="text-[var(--muted)]">
      {project.created_at
        ? new Date(project.created_at).toLocaleDateString("en-GB")
        : "—"}
    </div>

    <div>
      <span
        className={`px-2 py-1 rounded-md text-xs border ${
          project.data_status === "Ready for Handover"
            ? "border-[var(--green)] text-[var(--green)]"
            : project.data_status === "Pending Alignment"
            ? "border-[var(--red)] text-[var(--red)]"
            : project.data_status === "Pending QC"
            ? "border-[var(--amber)] text-[var(--amber)]"
            : "border-[var(--amber)] text-[var(--amber)]"
        }`}
      >
        {project.data_status}
      </span>
    </div>

    <div>
      <span
        className={`px-2 py-1 rounded-md text-xs border ${
          project.ivion_status === "Pending"
            ? "border-[var(--red)] text-[var(--red)]"
            : project.ivion_status === "Incoming" ||
              project.ivion_status === "Processed"
            ? "border-[var(--amber)] text-[var(--amber)]"
            : project.ivion_status === "Aligned" && project.bundle_saved
            ? "border-[var(--green)] text-[var(--green)]"
            : "border-[var(--amber)] text-[var(--amber)]"
        }`}
      >
        {project.ivion_status === "Incoming" ||
        project.ivion_status === "Processed"
          ? "Aligning"
          : project.ivion_status === "Aligned" && project.bundle_saved
          ? "Ready for Deletion"
          : project.ivion_status}
      </span>
    </div>

    <div className="flex items-center gap-4">
      <button
        onClick={() => router.push(`/projects/${project.id}`)}
        className="text-[var(--muted)] hover:text-[var(--accent)]"
      >
        <Eye size={16} />
      </button>

      <button
        onClick={() => router.push(`/projects/${project.id}/edit`)}
        className="text-[var(--muted)] hover:text-[var(--amber)]"
      >
        <Pencil size={16} />
      </button>

      <button
        onClick={() => handleArchiveProject(project.id)}
        className="text-[var(--muted)] hover:text-[var(--red)]"
      >
        <Archive size={16} />
      </button>
    </div>
  </div>
);




  return (
    <main className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
    <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-8">

      {/* Page Header */}

      <div className="flex justify-between items-start mb-6">

  <div>
    <h1 className="text-2xl font-semibold tracking-wide">
      Projects
    </h1>

    <p className="mt-1 text-sm text-[var(--muted)]">
      Manage active projects.
    </p>
  </div>

  <HeaderActions />

</div>

      {/* Navigation */}

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <Navbar />

        <Button variant="primary" onClick={() => setShowModal(true)}>
          Add project
        </Button>
      </div>




     <div className="mb-6 flex flex-col md:flex-row gap-4">

  <input
    type="text"
    placeholder="Search project number, client, or project name..."
    value={searchTerm}
    onChange={(e) => setSearchTerm(e.target.value)}
    className="flex-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl px-4 py-3 text-sm outline-none focus:border-[var(--accent)]/40"
  />

  <select
    value={sortBy}
    onChange={(e) => setSortBy(e.target.value)}
    className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-4 py-3 text-sm"
  >
    <option value="newest">Newest First</option>
    <option value="oldest">Oldest First</option>
    <option value="az">Project Name A-Z</option>
    <option value="za">Project Name Z-A</option>
    <option value="projectAsc">Project No Asc</option>
    <option value="projectDesc">Project No Desc</option>
  </select>

  <select
    value={statusFilter}
    onChange={(e) => setStatusFilter(e.target.value)}
    className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-4 py-3 text-sm"
  >
    <option value="all">All Statuses</option>
    <option value="Pending Alignment">Pending Alignment</option>
    <option value="Pending QC">Pending QC</option>
    <option value="Ready for Handover">Ready for Handover</option>
    <option value="Missing Scan">Missing Scan</option>
    <option value="Missing Area">Missing Area</option>
    <option value="Data Slips">Data Slips</option>
  </select>

</div>




      {/* Projects Table */}

      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-x-auto overflow-y-auto max-h-[70vh]">

        {/* Table Header */}

        <div className="sticky top-0 z-20 min-w-[1000px] grid grid-cols-8 gap-4 px-6 py-4 border-b border-[var(--border)] bg-[var(--surface)] text-xs uppercase tracking-wider text-[var(--faint)]">

          <div>Project No.</div>
          <div>Client</div>
          <div className="col-span-2">Project Name</div>
          <div>Created</div>
          <div>Data Status</div>
          <div>IVION Status</div>
          <div>Actions</div>

        </div>

        {/* Rows: standalone projects and expandable parent groups */}

        {topLevel.map((entry, index) => {
          if (entry.type === "single") {
            return <ProjectRow key={`s-${index}`} project={entry.project} />;
          }

          const isOpen = !!expanded[entry.key];

          return (
            <div key={`g-${entry.key}`}>
              {/* Parent group header */}
              <button
                onClick={() => toggleGroup(entry.key)}
                className="w-full text-left min-w-[1000px] grid grid-cols-8 gap-4 px-6 py-4 items-center border-b border-[var(--border)] bg-[var(--surface-2)] hover:bg-[var(--surface-2)] transition-all"
              >
                <div className="font-semibold flex items-center gap-2">
                  {isOpen ? (
                    <ChevronDown size={16} className="text-[var(--accent)]" />
                  ) : (
                    <ChevronRight size={16} className="text-[var(--accent)]" />
                  )}
                  {entry.parent.project_no}
                </div>

                <div className="text-[var(--muted)]">{entry.parent.client}</div>

                <div className="col-span-2 text-[var(--text)]">
                  {entry.parent.project_name ||
                    (entry.parent.synthesized ? "Project group" : "")}
                </div>

                <div className="text-[var(--muted)]">
                  {entry.parent.created_at
                    ? new Date(entry.parent.created_at).toLocaleDateString("en-GB")
                    : "—"}
                </div>

                <div className="col-span-2 flex items-center gap-2 text-xs text-[var(--accent)]">
                  <Layers size={14} />
                  {entry.children.length} sub-project
                  {entry.children.length === 1 ? "" : "s"}
                </div>

                <div className="text-xs text-[var(--faint)]">
                  {isOpen ? "Hide" : "Show"}
                </div>
              </button>

              {/* Sub-project rows */}
              {isOpen &&
                entry.children.map((child: any, ci: number) => (
                  <ProjectRow key={`c-${entry.key}-${ci}`} project={child} isChild />
                ))}
            </div>
          );
        })}

      </div>

       {showModal && (
  <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">

    <div className="w-[95%] max-w-[500px] bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6">

      <h2 className="text-xl font-semibold mb-6">
        Add Project
      </h2>

      <div className="space-y-4">

        <input
          value={projectNo}
          onChange={(e) => setProjectNo(e.target.value)}
          placeholder="Project Number"
          className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-xl px-4 py-3 outline-none"
        />

        <input
         value={client}
           onChange={(e) => setClient(e.target.value)}
           placeholder="Client Name"
          className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-xl px-4 py-3 outline-none"
        />

        <input
           value={projectName}
           onChange={(e) => setProjectName(e.target.value)}
           placeholder="Project Name"
          className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-xl px-4 py-3 outline-none"
        />

      </div>

      <div className="flex justify-end gap-3 mt-6">

        <button
          onClick={() => setShowModal(false)}
          className="px-4 py-2 text-[var(--muted)]"
        >
          Cancel
        </button>

        <Button variant="primary" onClick={handleCreateProject}>
         Create project
         </Button>

      </div>

    </div>

  </div>
)}

    </div>
    </main>
  );
}
