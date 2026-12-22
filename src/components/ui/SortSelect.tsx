"use client";

import { Select } from "@/components/ui/Controls";
import { PROJECT_SORTS, type ProjectSort } from "@/lib/sort-projects";

export default function SortSelect({ value, onChange, newestLabel }: { value: ProjectSort; onChange: (v: ProjectSort) => void; newestLabel?: string }) {
  return (
    <Select value={value} onChange={(v) => onChange(v as ProjectSort)} label="Sort" className="w-auto">
      {PROJECT_SORTS.map((s) => (
        <option key={s.id} value={s.id}>
          {s.id === "newest" && newestLabel ? newestLabel : s.label}
        </option>
      ))}
    </Select>
  );
}
