"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import Name from "@/components/ui/Name";

type Props = {
  project: any;
};

export default function IvionRow({ project }: Props) {
  const [status, setStatus] = useState(project.ivion_status);

  const [bundleSaved, setBundleSaved] = useState(
    project.bundle_saved || false
  );

  const [deletedFromIvion, setDeletedFromIvion] = useState(
    project.deleted_from_ivion || false
  );

  async function handleStatusChange(
    newStatus: string
  ) {
    setStatus(newStatus);

    const { error } = await supabase
      .from("projects")
      .update({
        ivion_status: newStatus,
      })
      .eq("id", project.id);

    if (error) {
      console.error(error);
    }
  }

  async function toggleBundle(checked: boolean) {
    setBundleSaved(checked);
    if (!checked) {
      setDeletedFromIvion(false);
      await supabase.from("projects").update({ deleted_from_ivion: false }).eq("id", project.id);
    }
    const { error } = await supabase.from("projects").update({ bundle_saved: checked }).eq("id", project.id);
    if (error) console.error(error);
  }

  async function toggleDeleted(checked: boolean) {
    setDeletedFromIvion(checked);
    const { error } = await supabase.from("projects").update({ deleted_from_ivion: checked }).eq("id", project.id);
    if (error) console.error(error);
  }

  const statusSelect = (
    <select
      value={status}
      onChange={(e) => handleStatusChange(e.target.value)}
      aria-label={`IVION status for ${project.project_no}`}
      className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]/60"
    >
      <option value="Pending">Pending</option>
      <option value="Incoming">Incoming</option>
      <option value="Processed">Processed</option>
      <option value="Aligned">Aligned</option>
    </select>
  );
  const box = (
    label: string,
    checked: boolean,
    disabled: boolean,
    onChange: (v: boolean) => void,
    danger?: boolean
  ) => (
    <label className={`flex items-center gap-2 text-sm ${disabled ? "opacity-40" : "cursor-pointer"}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className={`h-4 w-4 cursor-pointer ${danger ? "accent-[var(--red)]" : "accent-[var(--accent)]"}`}
      />
      <span className="md:sr-only">{label}</span>
    </label>
  );

  return (
    <div className="grid grid-cols-1 gap-3 border-b border-[var(--border)] px-4 py-3 md:grid-cols-[110px_minmax(0,1fr)_180px_110px_90px] md:items-center md:gap-4">
      <div className="num text-sm font-semibold">#{project.project_no}</div>
      <div className="min-w-0">
        <Name text={project.project_name} className="font-medium" />
        <Name text={project.client} className="mt-0.5 text-xs text-[var(--muted)]" />
      </div>
      <div>{statusSelect}</div>
      <div className="flex gap-6 md:contents">
        <div className="md:flex md:justify-center">{box("Bundle saved", bundleSaved, status !== "Aligned", toggleBundle)}</div>
        <div className="md:flex md:justify-center">{box("Deleted from IVION", deletedFromIvion, !bundleSaved, toggleDeleted, true)}</div>
      </div>
    </div>
  );
}
