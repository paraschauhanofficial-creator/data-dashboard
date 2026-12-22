"use client";

import Button from "@/components/ui/Button";
import { Plus } from "lucide-react";
import { authFetch } from "@/lib/auth-fetch";
import { Overview, type Summary } from "@/components/dashboard/Overview";
import { PageShell, PageLoading } from "@/components/ui/Page";
import Modal from "@/components/ui/Modal";
import { inputClass } from "@/components/ui/Controls";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { everyWhileVisible } from "@/lib/every-while-visible";

// The Dashboard: one summary of Tijori, Teams and IVION. Every number links to
// the page (and filter) that shows the projects behind it.
export default function Home() {
  const router = useRouter();
  const [authLoading, setAuthLoading] = useState(true);
  const [sum, setSum] = useState<Summary | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [projectNo, setProjectNo] = useState("");
  const [client, setClient] = useState("");
  const [projectName, setProjectName] = useState("");
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) router.push("/login");
      else setAuthLoading(false);
    });
  }, [router]);

  // Loaded when the page opens or is shown again.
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

  async function handleCreateProject() {
    if (!projectNo || !client || !projectName) {
      setAddError("Fill in the project number, client and name.");
      return;
    }
    const { error } = await supabase.from("projects").insert([
      { project_no: projectNo, client, project_name: projectName, data_status: "Pending Alignment", ivion_status: "Incoming", bundle_saved: false, archived: false },
    ]);
    if (error) {
      setAddError(error.message);
      return;
    }
    setProjectNo("");
    setClient("");
    setProjectName("");
    setAddError(null);
    setShowModal(false);
    router.push("/projects");
  }

  if (authLoading) return <PageLoading />;

  return (
    <PageShell
      title="Dashboard"
      subtitle="Live view of Tijori, Teams and IVION. Click any number to see the projects behind it."
      action={
        <Button variant="primary" onClick={() => setShowModal(true)}>
          <Plus size={16} />
          Add project
        </Button>
      }
    >
      <Overview sum={sum} />

      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title="Add project"
        subtitle="Create a new project in the Projects list."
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
          {addError && <p className="text-sm text-[var(--red)]">{addError}</p>}
        </div>
      </Modal>
    </PageShell>
  );
}
