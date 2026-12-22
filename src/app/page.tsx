"use client";

import Button from "@/components/ui/Button";
import { Eye, Plus } from "lucide-react";
import { authFetch } from "@/lib/auth-fetch";
import { Donut } from "@/components/dashboard/Charts";
import { Overview, Panel, type Summary } from "@/components/dashboard/Overview";
import { PageShell, PageLoading } from "@/components/ui/Page";
import Modal from "@/components/ui/Modal";
import Name from "@/components/ui/Name";
import { inputClass } from "@/components/ui/Controls";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { everyWhileVisible } from "@/lib/every-while-visible";

export default function Home() {
  const [projects, setProjects] = useState<any[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);

  const [projectNo, setProjectNo] = useState("");
  const [client, setClient] = useState("");
  const [projectName, setProjectName] = useState("");
  const router = useRouter();
  const [sum, setSum] = useState<Summary | null>(null);

  useEffect(() => {
    checkAuth();
  }, []);

  // The summary of Tijori, Teams and IVION; loaded when the page opens or is shown again.
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const res = await authFetch("/api/dashboard").catch(() => null);
      if (res && res.ok && alive) setSum(await res.json());
    };
    load();
    const stop = everyWhileVisible(load, 0);
    return () => {
      alive = false;
      stop();
    };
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
        <Overview sum={sum} />

        {/* The Revit / data pipeline (from the Projects list) */}
        <section className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Panel title="Data pipeline" sub="Revit alignment, scan QC and IVION clean-up, from the Projects list" href="/data">
            <Donut slices={legend.map((l) => ({ ...l, href: "/data" }))} unit="open tasks" />
          </Panel>
          <div className="flex max-h-[560px] flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 md:p-6 xl:h-[440px]">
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
        </section>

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

