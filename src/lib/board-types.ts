// The Oversight board's stages and shapes (shared by the page and the server).

export const BOARD_STAGES = [
  { key: "awaiting", label: "Awaiting data" },
  { key: "ivion", label: "Data in IVION" },
  { key: "downloaded", label: "Data downloaded" },
  { key: "production", label: "In production" },
  { key: "productionDone", label: "Production done" },
  { key: "delivered", label: "Delivered" },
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

