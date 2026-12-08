import EditProjectForm from "@/components/projects/EditProjectForm";
import { createClient } from "@/lib/supabase-server";
import BackButton from "@/components/BackButton";

export default async function EditProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const supabase = await createClient();

  const { data: project, error } = await supabase
    .from("projects")
    .select("*")
    .eq("id", id)
    .single();

  if (error || !project) {
    return (
      <main className="min-h-screen bg-[var(--bg)] text-[var(--text)] p-8">
        Project not found
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--bg)] text-[var(--text)] p-8">
      <BackButton />

      <h1 className="text-2xl font-semibold mb-6">
        Edit Project
      </h1>

      <EditProjectForm project={project} />
    </main>
  );
}