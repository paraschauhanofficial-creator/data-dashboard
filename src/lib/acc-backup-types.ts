// ACC backup (Data page → ACC backup): point-cloud files from the project
// drives (T:, RCS) and the E57 folder, uploaded to the right place on ACC:
//   <client ACC project, e.g. "Gensler 2025"> › Project Files › Active ›
//   <YYMM>BS_<no>_<name> › [<no>-<sub>_<name> ›] Incoming › Point Cloud ›
//   E57 | Aerial | VLX | MLX | RTC | Revo
// Anything not certain is asked once and remembered ("learned").

export const KINDS = ["Aerial", "VLX", "MLX", "RTC", "Revo"] as const;
export type Kind = (typeof KINDS)[number] | "E57";
export const BASICS = ["Incoming", "Milestones", "WIP", "Shared"] as const;

// What SyncHub reads from ACC (names and sizes only).
export type AccFile = { n: string; s: number };
export type AccPc = Partial<Record<Kind | "Other", AccFile[]>>; // Incoming › Point Cloud › <kind>
// parent: a folder in Active that groups project folders ("Chase Banks").
export type AccFolder = { name: string; url?: string; parent?: string; pc?: AccPc; subs?: AccFolder[] };
export type AccProject = { name: string; url?: string; hub?: string; readAt?: string; active: AccFolder[] }; // readAt: when its folders were read
export type AccStructure = { readAt: string | null; listedAt?: string; projects: AccProject[] };

export type FileState = "toUpload" | "uploading" | "onAcc" | "failed" | "waiting";
// where: the drive folder ("T::2605BS_666_…", root label then folder) or the E57 folder; p: the path inside it.
export type PlanFile = { key: string; n: string; s: number; src: "T:" | "E57"; where: string; p: string; from: string; state: FileState; note?: string; at?: string; later?: boolean }; // later: failed before, the automatic backup waits a while before trying again
// place: the sub-project key ("769-1", an ACC folder name, or "" for the project) used for a chosen sub-folder.
export type PlanGroup = { kind: Kind; sub: string | null; place: string; subFolder: string | null; subChosen: boolean; exists: boolean; files: PlanFile[] };
export type PlanState = "upToDate" | "toUpload" | "uploading" | "confirm" | "noClient" | "accNotRead" | "problem";
export type PlanProject = {
  no: string;
  name: string;
  client: string;
  status: string;
  accProject: string | null; // "Gensler 2025"
  accUrl: string | null; // its Files page on ACC
  folder: string | null; // project folder on ACC, existing or to be created
  folderExists: boolean;
  parent: string | null; // Active › <parent> › folder (e.g. "Chase Banks")
  state: PlanState;
  why: string;
  groups: PlanGroup[];
  counts: { files: number; onAcc: number; toUpload: number; uploading: number; failed: number; waiting: number; bytesToUpload: number };
};

// A question for you; the answer is remembered.
export type Ask =
  | { id: string; type: "client"; no: string; client: string; text: string; choices: string[] } // client → ACC project
  | { id: string; type: "same"; no: string; folder: string; accProject: string; text: string } // folder found by number, name differs
  | { id: string; type: "pick"; no: string; text: string; choices: { accProject: string; folder: string }[] } // several folders with the number
  | { id: string; type: "create"; no: string; folder: string; accProject: string; text: string; choices: string[] } // project folder missing
  | { id: string; type: "sub"; no: string; segment: string; text: string; choices: { no: string; name: string }[] } // drive folder → sub-project
  | { id: string; type: "kind"; no: string; segment: string; text: string } // drive folder → Aerial / VLX / …
  | { id: string; type: "e57"; file: string; text: string }; // E57 file → project

export type Learned = {
  clients: Record<string, { acc: string; by: string; at: string }>; // client (Tijori) → ACC project base name ("SIBS")
  folders: Record<string, { accProject: string; folder: string; parent?: string; by: string; at: string }>; // project no → ACC project folder (confirmed)
  create: Record<string, { accProject: string; folder: string; parent?: string; by: string; at: string }>; // project no → create this folder (approved)
  subFolders: Record<string, { name: string; by: string; at: string }>; // "<no>|<place>" → sub-folder in the project folder ("." = the project folder itself)
  subs: Record<string, { sub: string; by: string; at: string }>; // "<no>|<drive folder>" → sub-project no ("" = main)
  kinds: Record<string, { kind: Kind; by: string; at: string }>; // "<no>|<drive folder>" → Aerial / VLX / …
  e57: Record<string, { no: string; by: string; at: string }>; // E57 file → project no
};

// A test upload you start from the page: one file into one folder (created if missing).
export type TestUpload = { project: string; path: string[]; create: string[]; file: { key: string; n: string; s: number; src: "T:" | "E57"; where: string; p: string }; state: "queued" | "uploading" | "verified" | "failed"; note?: string; by: string; at: string };
export type Upload = { state: "queued" | "uploading" | "uploaded" | "verified" | "failed"; no: string; target: string; at: string; note?: string; tries?: number };
// on: automatic (everything certain, all the time). queue: projects you asked
// for by hand; they go first, and leave the queue when they have been done.
export type BackupRun = { on: boolean; by?: string; at?: string; queue: string[] };
export type BackupPlan = {
  accReadAt: string | null;
  e57ReadAt: string | null;
  e57Folder: string | null;
  run: BackupRun;
  projects: PlanProject[];
  asks: Ask[];
  learned: Learned;
  test: TestUpload | null;
  // What SyncHub read on ACC, for choosing a place by hand: each ACC project's
  // grouping folders and project folders (with their sub-folders).
  readFirst: { name: string; url: string | null }[]; // ACC projects to read now (asked by hand)
  drives: { id: string; label: string; root: string | null; at: string; projects: number }[]; // drive folders read (any computer)
  accTree: { name: string; groups: string[]; folders: { name: string; parent?: string; subs: string[] }[] }[];
  totals: { toUploadFiles: number; toUploadBytes: number; onAccFiles: number; projectsToUpload: number; uploading: { n: string; no: string; note?: string; at?: string; files: number } | null };
};
