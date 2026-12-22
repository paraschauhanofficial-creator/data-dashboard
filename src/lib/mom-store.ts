import { readJson, writeJson } from "@/lib/synchub-store";

// MOM (minutes of meeting) for the daily Project Discussion Call.
//
// SyncHub reads the meeting's recap (AI summary) once Teams has it, builds
// MOM-DDMMYY.docx from the previous MOM in OneDrive and posts it in the
// Project Overview Call chat. This file holds the settings and one record
// per meeting day; the dashboard decides which day is due, so SyncHub never
// works on an older date by mistake.
//
// Working days are Monday to Friday (India time). A day is due from the end
// of its meeting until the next working day's meeting starts: Friday's MOM
// is made on Friday (or before Monday's meeting at the latest) and carries
// Monday as its follow-up date. A day that passes without a MOM is "missed"
// and is never made automatically afterwards.

export type MomChat = { title: string; thread: string };
export type MomSettings = {
  enabled: boolean;
  account: string; // the Microsoft account whose OneDrive holds the MOMs
  recapChat: MomChat; // where the meeting and its recap are
  postChat: MomChat; // where the MOM is shared
  meetingStart: string; // "17:30" India time
  meetingEnd: string; // "18:00"
};

export type MomTask = { title: string; text: string };
export type MomNote = { level: 0 | 1; title: string; text: string };
export type MomStatus = "waiting" | "working" | "built" | "shared" | "failed" | "missed" | "skipped" | "manual";

export type MomDay = {
  date: string; // YYYY-MM-DD (meeting day, India time)
  status: MomStatus;
  step?: string;
  momNo?: string; // "MOM-I-235"
  fileName?: string; // "MOM-111226.docx"
  fileId?: string; // OneDrive file id once uploaded
  webUrl?: string; // opens the file (owner)
  orgUrl?: string; // "people in BIMstream with the link can edit"
  previous?: string; // the MOM it carried forward from
  followUpFor?: string; // YYYY-MM-DD: next working day
  recapLabel?: string; // the meeting as Teams named it in the recap
  tasks?: MomTask[];
  notes?: MomNote[];
  prevTasks?: { text: string; done: boolean | null }[];
  error?: string;
  claimedAt?: string;
  sharedAt?: string;
  byHand?: boolean; // made and posted by hand, found in the chat by SyncHub
  updatedAt: string;
  runRequested?: string; // "Create & share now" pressed
};

export type MomStore = { settings: MomSettings; days: Record<string, MomDay> };

const FILE = "mom.json";

export const DEFAULT_SETTINGS: MomSettings = {
  enabled: true,
  account: "paras.chauhan@bimstream.com",
  recapChat: { title: "Project Discussion Call", thread: "19:meeting_ZWY3ZTU2MTItMzA4Yy00ZjBlLTk2ODctMTY0NTE0MzI3OTAz@thread.v2" },
  postChat: { title: "Project Overview Call", thread: "19:337b7acac22e4f199e0e827ac1f16ccb@thread.v2" },
  meetingStart: "17:30",
  meetingEnd: "18:00",
};

// A run SyncHub claimed but never reported back is free again after this.
export const CLAIM_MS = 20 * 60 * 1000;

export async function getMomStore(): Promise<MomStore> {
  const s = await readJson<Partial<MomStore>>(FILE, {});
  return {
    settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}) },
    days: s.days && typeof s.days === "object" ? s.days : {},
  };
}

export async function saveMomStore(s: MomStore) {
  const keys = Object.keys(s.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 120))) delete s.days[k];
  await writeJson(FILE, s);
}

// ---- dates (India time, UTC+05:30, no daylight saving) --------------------

const IST_MS = 330 * 60 * 1000;
const DAY_MS = 86400000;

export const istDate = (t: number) => new Date(t + IST_MS).toISOString().slice(0, 10);
const weekday = (d: string) => new Date(d + "T00:00:00Z").getUTCDay(); // 0 Sun … 6 Sat
export const isWorkday = (d: string) => weekday(d) >= 1 && weekday(d) <= 5;
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * DAY_MS).toISOString().slice(0, 10);
export const nextWorkday = (d: string) => {
  let x = addDays(d, 1);
  while (!isWorkday(x)) x = addDays(x, 1);
  return x;
};
export const prevWorkday = (d: string) => {
  let x = addDays(d, -1);
  while (!isWorkday(x)) x = addDays(x, -1);
  return x;
};
// The moment (UTC ms) of a clock time on an India date.
export const istAt = (d: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return Date.parse(d + "T00:00:00Z") + ((h || 0) * 60 + (m || 0)) * 60000 - IST_MS;
};

// The one meeting day a MOM may be made for right now, or null. It is the
// latest working day whose meeting has ended, and only until the next
// working day's meeting starts.
export function dueDate(now: number, s: MomSettings): string | null {
  let d = istDate(now);
  if (!isWorkday(d) || now < istAt(d, s.meetingEnd)) d = prevWorkday(d);
  if (now < istAt(d, s.meetingEnd)) return null;
  if (now >= istAt(nextWorkday(d), s.meetingStart)) return null;
  return d;
}

// "11/12/2026", "111226", "December 11, 2026"
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const fileNameFor = (d: string) => `MOM-${d.slice(8, 10)}${d.slice(5, 7)}${d.slice(2, 4)}.docx`;
export const longDate = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}`;

// Days that went by without a MOM become "missed" (said once).
export function markMissed(s: MomStore, now: number): MomDay[] {
  const due = dueDate(now, s.settings);
  const missed: MomDay[] = [];
  for (const day of Object.values(s.days)) {
    if (day.date === due) continue;
    if (["shared", "missed", "skipped", "manual"].includes(day.status)) continue;
    if (now >= istAt(nextWorkday(day.date), s.settings.meetingStart)) {
      day.status = "missed";
      day.step = undefined;
      day.updatedAt = new Date(now).toISOString();
      missed.push(day);
    }
  }
  return missed;
}

export function emptyDay(date: string): MomDay {
  return { date, status: "waiting", fileName: fileNameFor(date), followUpFor: nextWorkday(date), updatedAt: new Date().toISOString() };
}

// Is there a MOM for SyncHub to make or share now? (The same rules as the
// claim in /api/mom, without claiming it.) Told to SyncHub at its check-in,
// so it asks /api/mom only when there is.
export function momWaiting(s: MomStore, now = Date.now()): boolean {
  const due = dueDate(now, s.settings);
  if (!s.settings.enabled || !due) return false;
  const day = s.days[due];
  if (!day) return true;
  if (["shared", "skipped", "manual", "missed"].includes(day.status)) return false;
  if (day.status === "failed" && !day.runRequested) return false;
  if (day.claimedAt && now - Date.parse(day.claimedAt) < CLAIM_MS && day.status === "working") return false;
  return true;
}
