// The sort choice shared by the project lists (Data, IVION, Pipeline).
export type ProjectSort = "attention" | "newest" | "numAsc" | "numDesc";
export const PROJECT_SORTS: { id: ProjectSort; label: string }[] = [
  { id: "attention", label: "Needs attention first" },
  { id: "newest", label: "Newest added" },
  { id: "numAsc", label: "Project number ↑" },
  { id: "numDesc", label: "Project number ↓" },
];

// "769-21" → [769, 21]; "591.1" → [591, 1]; no number → last.
function parts(no?: string | null): [number, number] {
  const m = (no || "").match(/(\d+)(?:[.\-](\d+))?/);
  return m ? [Number(m[1]), m[2] ? Number(m[2]) : -1] : [Number.MAX_SAFE_INTEGER, 0];
}
export function compareNo(a?: string | null, b?: string | null): number {
  const [a1, a2] = parts(a);
  const [b1, b2] = parts(b);
  return a1 - b1 || a2 - b2;
}

// Sorts a copy. `attention` keeps the list's own order (it is already sorted
// that way); `newest` uses `addedAt` (ms, 0 when unknown → last).
export function sortProjects<T>(list: T[], sort: ProjectSort, no: (x: T) => string | null | undefined, addedAt: (x: T) => number): T[] {
  if (sort === "attention") return list;
  const out = [...list];
  if (sort === "newest") out.sort((a, b) => addedAt(b) - addedAt(a) || compareNo(no(b), no(a)));
  else if (sort === "numAsc") out.sort((a, b) => compareNo(no(a), no(b)));
  else out.sort((a, b) => compareNo(no(b), no(a)));
  return out;
}

// Tijori's "21 Dec 2026" (or an ISO date) → ms.
export function dayMs(s?: string | null): number {
  if (!s) return 0;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : 0;
}
