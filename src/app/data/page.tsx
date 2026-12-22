"use client";

import { useEffect, useState } from "react";
import { PageShell, PageLoading, Panel, EmptyState } from "@/components/ui/Page";
import { SearchBox, Select } from "@/components/ui/Controls";
import { supabase } from "@/lib/supabase";
import DataProjectRow from "@/components/data/DataProjectRow";
import DataOverview from "@/components/data/DataOverview";
import SubTabs from "@/components/ui/SubTabs";
import { useRouter } from "next/navigation";

export default function DataPage() {
  const [projects, setProjects] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState("");

  const [sortBy, setSortBy] = useState("newest");
const [statusFilter, setStatusFilter] = useState("all");

const [authLoading, setAuthLoading] = useState(true);
// Overview (IVION, project drives, Revit check) or the data entries.
const [tab, setTab] = useState<"overview" | "entries">("overview");
const router = useRouter();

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
      .select(`
        *,
        data_entries (*)
      `)
      .eq("archived", false)
      .order("created_at", { ascending: false });

    if (error) {
      console.error(error);
      return;
    }

    setProjects(data || []);
  }

  const filteredProjects = [...projects]
  .filter((project: any) => {
    const matchesSearch =
      project.project_no
        ?.toLowerCase()
        .includes(searchTerm.toLowerCase()) ||
      project.client
        ?.toLowerCase()
        .includes(searchTerm.toLowerCase()) ||
      project.project_name
        ?.toLowerCase()
        .includes(searchTerm.toLowerCase());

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


if (authLoading) return <PageLoading />;

  return (
    <PageShell title="Data" subtitle="Point clouds, Revit alignment and scan QC for each project.">
      <SubTabs
        label="Data"
        active={tab}
        onPick={(t) => setTab(t as "overview" | "entries")}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "entries", label: "Data entries", count: projects.length || null },
        ]}
      />
      {tab === "overview" && <DataOverview />}
      {tab === "entries" && (
      <>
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
        <div className="hidden grid-cols-[110px_minmax(0,1fr)_auto] gap-4 border-b border-[var(--border)] bg-[var(--surface-2)] px-4 py-2.5 text-[11.5px] text-[var(--faint)] md:grid">
          <div>Proj #</div>
          <div>Project</div>
          <div className="text-right">Data entries</div>
        </div>
        <div className="md:max-h-[72vh] md:overflow-y-auto">
          {filteredProjects.map((project) => (
            <DataProjectRow key={project.id} project={project} />
          ))}
          {filteredProjects.length === 0 && <EmptyState title="No projects match">Change the search or filters.</EmptyState>}
        </div>
      </Panel>
      </>
      )}
    </PageShell>
  );
}
