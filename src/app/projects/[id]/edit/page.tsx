import EditProjectForm from "@/components/projects/EditProjectForm";
import BackButton from "@/components/BackButton";
import { PageShell, Panel, EmptyState } from "@/components/ui/Page";
import { createClient } from "@/lib/supabase-server";

export default async function EditProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: project, error } = await supabase.from("projects").select("*").eq("id", id).single();

  if (error || !project) {
    return (
      <PageShell title="Edit project">
        <BackButton />
        <Panel>
          <EmptyState title="Project not found" />
        </Panel>
      </PageShell>
    );
  }

  return (
    <PageShell title="Edit project" subtitle={`#${project.project_no} · ${project.project_name || ""}`}>
      <BackButton />
      <Panel className="max-w-2xl p-4 md:p-5">
        <EditProjectForm project={project} />
      </Panel>
    </PageShell>
  );
}
