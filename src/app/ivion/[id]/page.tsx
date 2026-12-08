import { createClient } from "@/lib/supabase-server";
import Navbar from "@/components/Navbar";
import IvionRow from "@/components/ivion/ivionrow";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const supabase = await createClient();

  const { data: project } = await supabase
    .from("projects")
    .select("*")
    .eq("id", id)
    .single();

  if (!project) {
    return (
      <main className="min-h-screen bg-[var(--bg)] text-[var(--text)] p-8">
        Project not found
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--bg)] text-[var(--text)] px-4 md:px-8 py-6">
      <div className="mb-8">
        <h1 className="text-2xl font-semibold">
          {project.project_name}
        </h1>

        <p className="text-[var(--muted)]">
          {project.project_no} • {project.client}
        </p>
      </div>

      <div className="mb-8">
        <Navbar />
      </div>

      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden">
        <div className="grid grid-cols-5 gap-4 px-6 py-4 border-b border-[var(--border)] text-xs uppercase tracking-wider text-[var(--faint)]">
          <div>Project No.</div>
          <div>Client</div>
          <div>Project Name</div>
          <div>IVION Status</div>
          <div>Bundle Saved</div>
        </div>

        <IvionRow project={project} />
      </div>
    </main>
  );
}