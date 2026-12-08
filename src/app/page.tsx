"use client";

import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { Eye, Plus } from "lucide-react";
import Navbar from "@/components/Navbar";
import HeaderActions from "@/components/HeaderActions";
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

  if (authLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-[var(--muted)]">
        <span className="text-sm">Loading…</span>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-8">
        {/* Header */}
        <div className="mb-6 flex items-start justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Live view of the data and IVION pipeline.
            </p>
          </div>
          <HeaderActions />
        </div>

        {/* Nav + primary action */}
        <div className="mb-8 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <Navbar />
          <Button variant="primary" onClick={() => setShowModal(true)}>
            <Plus size={16} />
            Add project
          </Button>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <Card title="Active projects" value={projects.length} accent="blue" />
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
          <div className="flex h-[480px] flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 xl:col-span-2">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              Open task distribution
            </h2>

            <div className="flex flex-1 flex-col items-center justify-center">
              <div className="relative flex items-center justify-center">
                <div
                  className="h-52 w-52 rounded-full"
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
          <div className="flex h-[480px] flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 xl:col-span-3">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Active queue</h2>
              <span className="num text-xs text-[var(--muted)]">
                {queueItems.length} items
              </span>
            </div>

            <div className="flex-1 overflow-auto">
              <div className="min-w-[640px]">
                <div className="sticky top-0 grid grid-cols-[70px_56px_1fr_1fr_130px_40px] gap-3 border-b border-[var(--border)] bg-[var(--surface)] pb-2.5 text-[11px] font-medium tracking-wide text-[var(--faint)]">
                  <div>Source</div>
                  <div>ID</div>
                  <div>Client</div>
                  <div>Project</div>
                  <div>Task</div>
                  <div></div>
                </div>

                {queueItems.length === 0 && (
                  <div className="flex h-40 items-center justify-center text-sm text-[var(--muted)]">
                    Nothing in the queue — all caught up.
                  </div>
                )}

                {queueItems.map((item, index) => {
                  const color =
                    item.color === "red"
                      ? "var(--red)"
                      : item.color === "blue"
                      ? "var(--accent)"
                      : "var(--amber)";
                  return (
                    <div
                      key={index}
                      className="grid grid-cols-[70px_56px_1fr_1fr_130px_40px] items-center gap-3 border-b border-[var(--border)] py-3 text-sm"
                    >
                      <div
                        className="text-[11px] font-medium tracking-wide"
                        style={{
                          color:
                            item.source === "IVION"
                              ? "var(--green)"
                              : "var(--amber)",
                        }}
                      >
                        {item.source}
                      </div>

                      <div className="num text-[var(--faint)]">
                        {item.project.project_no}
                      </div>

                      <div className="truncate text-[var(--muted)]">
                        {item.project.client}
                      </div>

                      <div className="truncate text-[var(--text)]">
                        {item.project.project_name}
                      </div>

                      <div>
                        <span
                          className="inline-block rounded-md border px-2 py-0.5 text-xs"
                          style={{ borderColor: color, color }}
                        >
                          {item.task}
                        </span>
                      </div>

                      <div className="flex justify-end">
                        <button
                          onClick={() => {
                            if (item.source === "REVIT") {
                              router.push(`/data/${item.project.id}`);
                            } else {
                              router.push(`/ivion/${item.project.id}`);
                            }
                          }}
                          className="text-[var(--muted)] transition-colors hover:text-[var(--accent)]"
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
        </div>
      </div>

      {/* Add project modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <h2 className="text-lg font-semibold">Add project</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Create a new project in the pipeline.
            </p>

            <div className="mt-6 space-y-3">
              <input
                value={projectNo}
                onChange={(e) => setProjectNo(e.target.value)}
                placeholder="Project number"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm outline-none focus:border-[var(--accent)]"
              />
              <input
                value={client}
                onChange={(e) => setClient(e.target.value)}
                placeholder="Client name"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm outline-none focus:border-[var(--accent)]"
              />
              <input
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Project name"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                onClick={() => setShowModal(false)}
                className="h-9 rounded-lg px-4 text-sm text-[var(--muted)] transition-colors hover:text-[var(--text)]"
              >
                Cancel
              </button>
              <Button variant="primary" onClick={handleCreateProject}>
                Create project
              </Button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
