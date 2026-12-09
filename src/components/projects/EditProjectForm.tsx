"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Button from "@/components/ui/Button";
import { inputClass } from "@/components/ui/Controls";

type Props = {
  project: {
    id: string;
    project_no: string;
    client: string;
    project_name: string;
  };
};

export default function EditProjectForm({ project }: Props) {
  const [projectNo, setProjectNo] = useState(project.project_no);
  const [client, setClient] = useState(project.client);
  const [projectName, setProjectName] = useState(project.project_name);
  const [saving, setSaving] = useState(false);
  const router = useRouter();

  async function handleSave() {
    setSaving(true);
    const { error } = await supabase
      .from("projects")
      .update({ project_no: projectNo, client, project_name: projectName })
      .eq("id", project.id);
    setSaving(false);
    if (error) {
      console.error(error);
      alert("Failed to update project");
      return;
    }
    router.push(`/projects/${project.id}`);
  }

  const field = (label: string, value: string, onChange: (v: string) => void) => (
    <label className="block">
      <span className="block text-sm font-medium">{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} mt-1.5`} />
    </label>
  );

  return (
    <div className="space-y-4">
      {field("Project number", projectNo, setProjectNo)}
      {field("Client", client, setClient)}
      {field("Project name", projectName, setProjectName)}
      <div className="flex justify-end gap-2 pt-2">
        <Button onClick={() => router.back()}>Cancel</Button>
        <Button variant="primary" onClick={handleSave} disabled={saving}>
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </div>
  );
}
