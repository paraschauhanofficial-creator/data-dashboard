// The Oversight board's stages and shapes (shared by the page and the server).

export const BOARD_STAGES = [
  { key: "awaiting", label: "Awaiting data", short: "Awaiting" },
  { key: "ivion", label: "Data in IVION", short: "In IVION" },
  { key: "downloaded", label: "Data downloaded", short: "On drive" },
  { key: "production", label: "In production", short: "Production" },
  { key: "productionDone", label: "Production done", short: "Prod. done" },
  { key: "delivered", label: "Delivered", short: "Delivered" },
] as const;
export type BoardStageKey = (typeof BOARD_STAGES)[number]["key"];
export type CellState = "done" | "current" | "partial" | "todo" | "na";
export type Cell = {
  state: CellState;
  note?: string;
  // For "partial": how much is done, 0–1 (the block fills that far).
  part?: number;
  manual?: { state: "done" | "na"; by: string; at: string };
};

export type BoardRow = {
  no: string;
  name: string;
  client: string;
  status: string;
  cells: Record<BoardStageKey, Cell>;
  at: number; // index of the current stage (0–5), 6 = all done
  waiting: string[]; // what we are waiting for
  dates: { added?: string; planned?: string; target?: string; lastProduction?: string; lastDelivered?: string };
  daysLeft: number | null; // to the target date
  team: { pm?: string; arch?: string; mep?: string; qc?: string };
  subs: BoardRow[];
  isSub: boolean;
  // More data came in after the project moved on: how many datasets, since when.
  newData?: { count: number; total: number; since: string; at: BoardStageKey };
};
export type BoardData = { updatedAt: string; rows: BoardRow[]; clients: string[] };


// Where a "waiting for" line gets fixed. A sub-project's line starts with its
// number ("804-1: …"); the link opens that page at that project.
export function waitingLink(no: string, text: string): { href: string; label: string } | null {
  const m = /^(\d+(?:-\d+)*):\s*(.*)$/.exec(text);
  const n = m ? m[1] : no;
  const t = m ? m[2] : text;
  const q = `project=${encodeURIComponent(n)}`;
  if (/in teams/i.test(t)) return { href: `/time-tracking?${q}`, label: "Teams" };
  if (/time tracker/i.test(t)) return { href: `/time-tracking?${q}`, label: "Time Tracking" };
  if (/production to do/i.test(t)) return null;
  if (/not (downloaded|on the drive)|to download/i.test(t)) return { href: `/data?${q}`, label: "Data" };
  if (/dataset management|bundle/i.test(t)) return { href: `/ivion?tab=dm&${q}`, label: "IVION" };
  if (/processing|uploading|upload failed|uploads failed|not processed/i.test(t)) return { href: `/ivion?tab=processing&${q}`, label: "IVION" };
  if (/ivion|scan data/i.test(t)) return { href: `/ivion?${q}`, label: "IVION" };
  if (/delivery/i.test(t)) return { href: `/todo?tab=deliveries&${q}`, label: "Deliveries" };
  return null;
}
