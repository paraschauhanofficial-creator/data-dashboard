import Link from "next/link";
import { Pencil } from "lucide-react";
import BackButton from "@/components/BackButton";
import { PageShell, Panel, EmptyState } from "@/components/ui/Page";
import Pill, { dataTone, ivionView } from "@/components/ui/Pill";
import { createClient } from "@/lib/supabase-server";

export default async function ProjectDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: project, error } = await supabase.from("projects").select("*").eq("id", id).single();

  if (error || !project) {
    return (
      <PageShell title="Project">
        <BackButton />
        <Panel>
          <EmptyState title="Project not found">It may have been removed or archived.</EmptyState>
        </Panel>
      </PageShell>
    );
  }

  const iv = ivionView(project.ivion_status, project.bundle_saved);
  const rows: [string, React.ReactNode][] = [
    ["Project number", <span key="n" className="num">#{project.project_no}</span>],
    ["Client", project.client || "—"],
    ["Project name", project.project_name || "—"],
    ["Data status", <Pill key="d" tone={dataTone(project.data_status)}>{project.data_status || "—"}</Pill>],
    ["IVION status", <Pill key="i" tone={iv.tone}>{iv.label}</Pill>],
    [
      "Created",
      project.created_at
        ? new Date(project.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
        : "—",
    ],
  ];

  return (
    <PageShell
      title={project.project_name || `Project ${project.project_no}`}
      subtitle={`#${project.project_no} · ${project.client || ""}`}
      action={
        <Link
          href={`/projects/${project.id}/edit`}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border)] px-4 text-sm font-medium text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
        >
          <Pencil size={15} />
          Edit
        </Link>
      }
    >
      <BackButton />
      <Panel className="max-w-3xl">
        <dl className="divide-y divide-[var(--border)]">
          {rows.map(([label, value]) => (
            <div key={label} className="grid grid-cols-1 gap-1 px-4 py-3 sm:grid-cols-[160px_minmax(0,1fr)] sm:gap-4 md:px-5">
              <dt className="text-sm text-[var(--muted)]">{label}</dt>
              <dd className="min-w-0 text-sm [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </PageShell>
  );
}
