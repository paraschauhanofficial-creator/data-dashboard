import { createClient } from "@/lib/supabase-server";
import BackButton from "@/components/BackButton";
import IvionRow from "@/components/ivion/ivionrow";
import { PageShell, Panel, EmptyState } from "@/components/ui/Page";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: project } = await supabase.from("projects").select("*").eq("id", id).single();

  if (!project) {
    return (
      <PageShell title="IVION">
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
        <div className="hidden grid-cols-[110px_minmax(0,1fr)_180px_110px_90px] gap-4 border-b border-[var(--border)] bg-[var(--surface-2)] px-4 py-2.5 text-[11.5px] text-[var(--faint)] md:grid">
          <div>Proj #</div>
          <div>Project</div>
          <div>IVION status</div>
          <div className="text-center">Bundle saved</div>
          <div className="text-center">Deleted</div>
        </div>
        <IvionRow project={project} />
      </Panel>
    </PageShell>
  );
}
