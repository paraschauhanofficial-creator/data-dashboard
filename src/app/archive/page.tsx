"use client";

import { useEffect, useState } from "react";
import { PageShell, PageLoading, Panel, EmptyState } from "@/components/ui/Page";
import { SearchBox } from "@/components/ui/Controls";
import Name from "@/components/ui/Name";
import { supabase } from "@/lib/supabase";
import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";

export default function ArchivePage() {
  const [projects, setProjects] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState("");

  const [authLoading, setAuthLoading] = useState(true);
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
      .select("*")
      .eq("archived", true)
      .order("created_at", { ascending: false });

    if (error) {
      console.error(error);
      return;
    }

    setProjects(data || []);
  }

  async function handleRestoreProject(projectId: string) {
    const confirmed = window.confirm(
      "Restore this project?"
    );

    if (!confirmed) return;

    const { error } = await supabase
      .from("projects")
      .update({
        archived: false,
      })
      .eq("id", projectId);

    if (error) {
      console.error(error);
      return;
    }

    await fetchProjects();
  }

  const filteredProjects = projects.filter(
    (project: any) =>
      project.project_no
        ?.toLowerCase()
        .includes(searchTerm.toLowerCase()) ||
      project.client
        ?.toLowerCase()
        .includes(searchTerm.toLowerCase()) ||
      project.project_name
        ?.toLowerCase()
        .includes(searchTerm.toLowerCase())
  );

  if (authLoading) return <PageLoading />;


  return (
    <PageShell title="Archive" subtitle="Archived projects. Restore one to bring it back to the active lists." hideArchive>
      <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center">
        <SearchBox value={searchTerm} onChange={setSearchTerm} placeholder="Search number, client or name" />
        <span className="text-sm text-[var(--faint)] md:ml-auto">
          {filteredProjects.length} archived project{filteredProjects.length === 1 ? "" : "s"}
        </span>
      </div>

      <Panel className="overflow-hidden">
        <div className="hidden grid-cols-[110px_minmax(0,1fr)_110px] gap-4 border-b border-[var(--border)] bg-[var(--surface-2)] px-4 py-2.5 text-[11.5px] text-[var(--faint)] md:grid">
          <div>Proj #</div>
          <div>Project</div>
          <div className="text-right">Restore</div>
        </div>
        <div className="md:max-h-[72vh] md:overflow-y-auto">
          {filteredProjects.map((project) => (
            <div
              key={project.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-[var(--border)] px-4 py-3 md:grid-cols-[110px_minmax(0,1fr)_110px] md:gap-4"
            >
              <div className="num hidden text-sm font-semibold text-[var(--muted)] md:block">#{project.project_no}</div>
              <div className="min-w-0">
                <span className="num text-sm font-semibold text-[var(--muted)] md:hidden">#{project.project_no}</span>
                <Name text={project.project_name} className="text-[var(--muted)]" />
                <Name text={project.client} className="mt-0.5 text-xs text-[var(--faint)]" />
              </div>
              <div className="flex justify-end">
                <button
                  onClick={() => handleRestoreProject(project.id)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 text-xs text-[var(--muted)] hover:border-[var(--green)]/50 hover:text-[var(--green)]"
                >
                  <RotateCcw size={14} />
                  Restore
                </button>
              </div>
            </div>
          ))}
          {filteredProjects.length === 0 && <EmptyState title="Nothing archived matches" />}
        </div>
      </Panel>
    </PageShell>
  );
}
