import { readJson, writeJson } from "@/lib/synchub-store";
import type { ManualEntry, ManualField, ManualStore } from "@/lib/project-manual-types";

// Values set by hand for projects (team, IVION, drives, folder) and project
// notes. Read by the Data overview, the Projects list and the Board, so a
// value set by hand shows everywhere.
const FILE = "project-manual.json";
const MAX_NOTES = 60;
const NO = /^\d{2,5}([.-]\d{1,3})*$/;

export async function getManual(): Promise<ManualStore> {
  const s = await readJson<ManualStore>(FILE, { projects: {} });
  return s && typeof s === "object" && s.projects ? s : { projects: {} };
}

const clean = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const CHOICES: Record<Exclude<ManualField, "folder">, string[]> = {
  team: ["active", "archived", "none"],
  ivion: ["done", "na"],
  drive: ["ok", "archived", "na"],
};

export type ManualAction =
  | { action: "set"; no: string; field: ManualField; value: string | null }
  | { action: "note"; no: string; text: string }
  | { action: "unnote"; no: string; id: string };

// Returns the project's entry, and whether saved results must be rebuilt
// (values feed the Data, Projects and Board pages; notes do not).
export async function applyManual(a: ManualAction, by: string): Promise<{ entry: ManualEntry; rebuild: boolean } | { error: string }> {
  const no = clean(a.no, 20);
  if (!NO.test(no)) return { error: "Bad project number" };
  const store = await getManual();
  const e: ManualEntry = (store.projects[no] ||= {});
  const at = new Date().toISOString();
  let rebuild = false;
  if (a.action === "set") {
    const v = a.value === null ? null : clean(a.value, 300);
    if (a.field === "folder") e.folder = v ? { path: v, by, at } : null;
    else if (a.field in CHOICES) {
      if (v !== null && !CHOICES[a.field].includes(v)) return { error: "Unknown value" };
      // The narrowing per field: a value from CHOICES for that field.
      (e as Record<string, unknown>)[a.field] = v === null ? null : { state: v, by, at };
    } else return { error: "Unknown field" };
    rebuild = true;
  } else if (a.action === "note") {
    const text = String(a.text ?? "").trim().slice(0, 2000);
    if (!text) return { error: "Empty note" };
    e.notes = [...(e.notes || []), { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text, by, at }].slice(-MAX_NOTES);
  } else if (a.action === "unnote") {
    e.notes = (e.notes || []).filter((n) => n.id !== a.id);
  } else return { error: "Unknown action" };
  store.updatedAt = at;
  await writeJson(FILE, store);
  return { entry: e, rebuild };
}
