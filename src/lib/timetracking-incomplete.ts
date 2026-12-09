// What a Time Tracking row looks like to the report builders (Excel and
// the Teams post), and the plain-words summary of what is incomplete.
export type SheetKey = "pc" | "arch" | "mep" | "dwg" | "pdf" | "qc";
export type Row = {
  no: string;
  name?: string;
  client?: string;
  status?: string;
  added?: string;
  team: { arch?: string; mep?: string; qc?: string; pm?: string };
  teamKnown: boolean;
  tracker?: {
    file?: string;
    path: string;
    modified?: string;
    areaSf?: number | null;
    teamState?: string;
  } | null;
  sheets: { key: SheetKey; state: "ok" | "miss" | "na" | "extra" | "absent"; hours: number }[];
  totalHours: number;
  lastEntry?: string | null;
  evaluated: boolean;
  pendingRead?: boolean;
  issues: string[];
  complete: boolean;
};

export const SHEETS: [SheetKey, string][] = [
  ["pc", "PC Alignment"],
  ["arch", "Architecture"],
  ["mep", "MEP"],
  ["dwg", "DWG"],
  ["pdf", "PDF"],
  ["qc", "QC"],
];

// What still has to be filled in this tracker, in plain words.
export function incomplete(r: Row): string {
  if (!r.evaluated) return r.pendingRead ? "Tracker not read yet" : "Not in production yet";
  if (!r.tracker) return r.pendingRead ? "Tracker not read yet" : "No tracker file found";
  if (r.issues.includes("Tracker could not be read")) return "Tracker file could not be opened";
  const parts: string[] = [];
  const missing = r.sheets.filter((s) => s.state === "miss").map((s) => SHEETS.find(([k]) => k === s.key)![1]);
  if (missing.length) parts.push(`Empty sheets: ${missing.join(", ")}`);
  if (!r.tracker.areaSf) parts.push("Area SF not filled");
  for (const i of r.issues) {
    if (/entries missing|Area SF missing|Tracker missing/.test(i)) continue;
    parts.push(i);
  }
  return parts.length ? parts.join("; ") : "Complete";
}

