import { createClient } from "@/lib/supabase-server";
import BackButton from "@/components/BackButton";
import DataProjectRow from "@/components/data/DataProjectRow";
import { PageShell, Panel, EmptyState } from "@/components/ui/Page";

export default async function DataProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: project, error } = await supabase
    .from("projects")
    .select(`*, data_entries (*)`)
    .eq("id", id)
    .single();

  if (error || !project) {
    return (
      <PageShell title="Data">
        <BackButton />
        <Panel>
          <EmptyState title="Project not found" />
        </Panel>
      </PageShell>
    );
  }

  return (
    <PageShell title={project.project_name || `Project ${project.project_no}`} subtitle={`#${project.project_no} · ${project.client || ""}`}>
      <BackButton />
      <Panel className="overflow-hidden">
        <div className="hidden grid-cols-[110px_minmax(0,1fr)_auto] gap-4 border-b border-[var(--border)] bg-[var(--surface-2)] px-4 py-2.5 text-[11.5px] text-[var(--faint)] md:grid">
          <div>Proj #</div>
          <div>Project</div>
          <div className="text-right">Data entries</div>
        </div>
        <DataProjectRow project={project} />
      </Panel>
    </PageShell>
  );
}
