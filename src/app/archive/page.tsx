"use client";

import { useEffect, useState } from "react";
import Navbar from "@/components/Navbar";
import HeaderActions from "@/components/HeaderActions";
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

  if (authLoading) {
    return (
      <main className="min-h-screen bg-[var(--bg)] flex items-center justify-center text-[var(--text)]">
        Loading...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--bg)] text-[var(--text)] px-4 md:px-8 py-6">

      <div className="flex justify-between items-start mb-8">

  <div>
    <h1 className="text-2xl font-semibold tracking-wide">
      Archive
    </h1>

    <p className="mt-1 text-sm text-[var(--muted)]">
      Manage archived projects.
    </p>
  </div>

  <HeaderActions hideArchive />

</div>

      <div className="mb-8">
        <Navbar />
      </div>

      <div className="mb-6">
        <input
          type="text"
          placeholder="Search project number, client, or project name..."
          value={searchTerm}
          onChange={(e) =>
            setSearchTerm(e.target.value)
          }
          className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-xl px-4 py-3 text-sm outline-none focus:border-[var(--accent)]/40"
        />
      </div>

      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-x-auto">

        <div className="min-w-[1000px]">

          <div className="grid grid-cols-[120px_250px_1fr_150px] gap-4 px-6 py-4 border-b border-[var(--border)] text-xs uppercase tracking-wider text-[var(--faint)]">
            <div>Project No.</div>
            <div>Client</div>
            <div>Project Name</div>
            <div>Actions</div>
          </div>

          {filteredProjects.map((project) => (
            <div
              key={project.id}
              className="grid grid-cols-[120px_250px_1fr_150px] gap-4 px-6 py-4 border-b border-[var(--border)] text-[var(--faint)] hover:text-[var(--muted)] transition-colors"
            >
              <div className="text-[var(--faint)]">
              {project.project_no}
              </div>

              <div className="text-[var(--muted)]">
              {project.client}
              </div>

               <div className="text-[var(--muted)]">
               {project.project_name}
               </div>

              <div>
                <button
                  onClick={() =>
                    handleRestoreProject(project.id)
                  }
                  className="text-[var(--muted)] hover:text-[var(--green)]"
                >
                  <RotateCcw size={18} />
                </button>
              </div>
            </div>
          ))}

        </div>

      </div>

    </main>
  );
}