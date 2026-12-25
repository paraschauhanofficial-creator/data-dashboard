// What was set by hand for a project (Projects and Data pages), on top of what
// SyncHub works out. Each value stays until it is set back to automatic.

export type ManualTeam = "active" | "archived" | "none";
export type ManualIvion = "done" | "na";
export type ManualDrive = "ok" | "archived" | "na";
type By = { by: string; at: string };
export type ProjectNote = { id: string; text: string; by: string; at: string };
export type ManualEntry = {
  team?: ({ state: ManualTeam } & By) | null;
  ivion?: ({ state: ManualIvion } & By) | null;
  drive?: ({ state: ManualDrive } & By) | null;
  folder?: ({ path: string } & By) | null;
  notes?: ProjectNote[];
};
export type ManualStore = { projects: Record<string, ManualEntry>; updatedAt?: string };
export type ManualField = "team" | "ivion" | "drive" | "folder";

export const TEAM_CHOICES: { v: ManualTeam; label: string }[] = [
  { v: "active", label: "Active" },
  { v: "archived", label: "Archived" },
  { v: "none", label: "No team" },
];
export const IVION_CHOICES: { v: ManualIvion; label: string }[] = [
  { v: "done", label: "Done" },
  { v: "na", label: "Not needed" },
];
export const DRIVE_CHOICES: { v: ManualDrive; label: string }[] = [
  { v: "ok", label: "On the drive" },
  { v: "archived", label: "Archived" },
  { v: "na", label: "Not needed" },
];
export const DRIVE_LABEL: Record<ManualDrive, string> = { ok: "On the drive", archived: "Archived", na: "Not needed" };
export const IVION_LABEL: Record<ManualIvion, string> = { done: "Done", na: "Not needed" };

// Which of a project's values were set by hand (for the amber dot).
export const handFields = (e: ManualEntry | undefined): ManualField[] => (["team", "ivion", "drive", "folder"] as const).filter((f) => !!e?.[f]);
