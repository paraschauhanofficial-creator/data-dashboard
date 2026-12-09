"use client";

import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { Eye, Plus } from "lucide-react";
import { PageShell, PageLoading } from "@/components/ui/Page";
import Modal from "@/components/ui/Modal";
import Name from "@/components/ui/Name";
import { inputClass } from "@/components/ui/Controls";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";

export default function Home() {
  const [projects, setProjects] = useState<any[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);

  const [projectNo, setProjectNo] = useState("");
  const [client, setClient] = useState("");
  const [projectName, setProjectName] = useState("");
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

  async function handleCreateProject() {
    if (!projectNo || !client || !projectName) return;

    const { error } = await supabase.from("projects").insert([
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
  }

  async function fetchProjects() {
    const { data } = await supabase
      .from("projects")
      .select("*")
      .eq("archived", false);

    setProjects(data || []);
  }

  const pendingAlignment = projects.filter(
    (p) => p.data_status === "Pending Alignment"
  ).length;

  const pendingQc = projects.filter(
    (p) =>
      p.data_status === "Pending QC" ||
      p.data_status === "Missing Area" ||
      p.data_status === "Missing Scan" ||
      p.data_status === "Data Slips"
  ).length;

  const activeOnIvion = projects.filter(
    (p) => p.ivion_status === "Aligned"
  ).length;

  const pendingIvionDeletion = projects.filter(
    (p) =>
      p.ivion_status === "Aligned" &&
      p.bundle_saved === true &&
      !p.deleted_from_ivion
  ).length;

  const openTasks = pendingAlignment + pendingQc + pendingIvionDeletion;

  const queueItems: any[] = [];

  projects.forEach((project) => {
    if (project.data_status === "Pending Alignment") {
      queueItems.push({
        source: "REVIT",
        project,
        task: "Pending Alignment",
        color: "amber",
      });
    }

    if (
      project.data_status === "Pending QC" ||
      project.data_status === "Missing Area" ||
      project.data_status === "Missing Scan" ||
      project.data_status === "Data Slips"
    ) {
      queueItems.push({
        source: "REVIT",
        project,
        task: project.data_status,
        color: "blue",
      });
    }

    if (
      project.ivion_status === "Incoming" ||
      project.ivion_status === "Processed"
    ) {
      queueItems.push({
        source: "IVION",
        project,
        task: "Pending Alignment",
        color: "amber",
      });
    }

    if (project.ivion_status === "Aligned" && !project.bundle_saved) {
      queueItems.push({
        source: "IVION",
        project,
        task: "Bundle Backup",
        color: "blue",
      });
    }

    if (
      project.ivion_status === "Aligned" &&
      project.bundle_saved &&
      !project.deleted_from_ivion
    ) {
      queueItems.push({
        source: "IVION",
        project,
        task: "Pending Deletion",
        color: "red",
      });
    }
  });

  const deg = (n: number) => (n * 360) / Math.max(openTasks, 1);
  const legend = [
    { label: "Revit alignment", value: pendingAlignment, color: "var(--amber)" },
    { label: "Scan QC", value: pendingQc, color: "var(--accent)" },
    {
      label: "IVION deletion",
      value: pendingIvionDeletion,
      color: "var(--red)",
    },
  ];

  if (authLoading) return <PageLoading />;


  return (
    <PageShell
      title="Dashboard"
      subtitle="Live view of the data and IVION pipeline."
      action={
        <Button variant="primary" onClick={() => setShowModal(true)}>
          <Plus size={16} />
          Add project
        </Button>
      }
    >
        {/* KPIs */}
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
          <div className="col-span-2 xl:col-span-1">
            <Card title="Active projects" value={projects.length} accent="blue" />
          </div>
          <Card title="Active on IVION" value={activeOnIvion} accent="green" />
          <Card
            title="Pending Revit alignment"
            value={pendingAlignment}
            accent="amber"
          />
          <Card title="Pending scan QC" value={pendingQc} accent="amber" />
          <Card
            title="Pending IVION deletion"
            value={pendingIvionDeletion}
            accent="red"
          />
        </div>

        {/* Panels */}
        <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-5">
          {/* Task distribution */}
          <div className="flex flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 md:p-6 xl:col-span-2 xl:h-[480px]">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              Open task distribution
            </h2>

            <div className="flex flex-1 flex-col items-center justify-center">
              <div className="relative flex items-center justify-center">
                <div
                  className="h-44 w-44 rounded-full md:h-52 md:w-52"
                  style={{
                    background: `conic-gradient(
                      var(--amber) 0 ${deg(pendingAlignment)}deg,
                      var(--accent) ${deg(pendingAlignment)}deg ${deg(
                      pendingAlignment + pendingQc
                    )}deg,
                      var(--red) ${deg(
                        pendingAlignment + pendingQc
                      )}deg 360deg
                    )`,
                  }}
                >
                  <div className="h-full w-full scale-[0.74] rounded-full bg-[var(--surface)]" />
                </div>

                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="num text-4xl font-semibold">{openTasks}</span>
                  <span className="mt-1 text-xs text-[var(--muted)]">
                    open tasks
                  </span>
                </div>
              </div>

              <div className="mt-8 w-full max-w-xs space-y-3">
                {legend.map((l) => (
                  <div
                    key={l.label}
                    className="flex items-center justify-between text-sm"
                  >
                    <span className="flex items-center gap-2 text-[var(--muted)]">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: l.color }}
                      />
                      {l.label}
                    </span>
                    <span className="num text-[var(--text)]">{l.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Active queue */}
          <div className="flex max-h-[560px] flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 md:p-6 xl:col-span-3 xl:h-[480px]">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Active queue</h2>
              <span className="num text-xs text-[var(--muted)]">
                {queueItems.length} items
              </span>
            </div>

            <div className="flex-1 overflow-auto">
              <div className="sticky top-0 hidden grid-cols-[64px_72px_minmax(0,1fr)_minmax(0,1.3fr)_140px_36px] gap-3 border-b border-[var(--border)] bg-[var(--surface)] pb-2.5 text-[11px] font-medium text-[var(--faint)] md:grid">
                <div>Source</div>
                <div>Proj #</div>
                <div>Client</div>
                <div>Project</div>
                <div>Task</div>
                <div></div>
              </div>

              {queueItems.length === 0 && (
                <div className="flex h-40 items-center justify-center text-sm text-[var(--muted)]">
                  Nothing in the queue. All caught up.
                </div>
              )}

              {queueItems.map((item, index) => {
                const color =
                  item.color === "red" ? "var(--red)" : item.color === "blue" ? "var(--accent)" : "var(--amber)";
                const open = () =>
                  router.push(item.source === "REVIT" ? `/data/${item.project.id}` : `/ivion/${item.project.id}`);
                return (
                  <div
                    key={index}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-[var(--border)] py-3 text-sm md:grid-cols-[64px_72px_minmax(0,1fr)_minmax(0,1.3fr)_140px_36px]"
                  >
                    <div
                      className="hidden text-[11px] font-medium md:block"
                      style={{ color: item.source === "IVION" ? "var(--green)" : "var(--amber)" }}
                    >
                      {item.source}
                    </div>
                    <div className="num hidden text-[var(--faint)] md:block">{item.project.project_no}</div>
                    <div className="hidden min-w-0 md:block">
                      <Name text={item.project.client} className="text-[var(--muted)]" />
                    </div>
                    <div className="min-w-0">
                      <div className="mb-0.5 flex items-center gap-2 text-[11px] md:hidden">
                        <span style={{ color: item.source === "IVION" ? "var(--green)" : "var(--amber)" }}>{item.source}</span>
                        <span className="num text-[var(--faint)]">#{item.project.project_no}</span>
                      </div>
                      <Name text={item.project.project_name} />
                      <Name text={item.project.client} className="text-xs text-[var(--muted)] md:hidden" />
                    </div>
                    <div className="col-start-1 md:col-start-auto">
                      <span
                        className="inline-block whitespace-nowrap rounded-md border px-2 py-0.5 text-xs"
                        style={{ borderColor: color, color }}
                      >
                        {item.task}
                      </span>
                    </div>
                    <div className="col-start-2 row-span-2 row-start-1 flex justify-end md:col-start-auto md:row-span-1 md:row-start-auto">
                      <button
                        onClick={open}
                        aria-label={`Open ${item.project.project_no}`}
                        className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--accent)]"
                      >
                        <Eye size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title="Add project"
        subtitle="Create a new project in the pipeline."
        footer={
          <>
            <Button onClick={() => setShowModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleCreateProject}>
              Create project
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <input value={projectNo} onChange={(e) => setProjectNo(e.target.value)} placeholder="Project number" className={inputClass} />
          <input value={client} onChange={(e) => setClient(e.target.value)} placeholder="Client name" className={inputClass} />
          <input value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="Project name" className={inputClass} />
        </div>
      </Modal>
    </PageShell>
  );
}
