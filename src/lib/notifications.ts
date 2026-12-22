import { readJson, writeJson } from "@/lib/synchub-store";
import { pushNotes } from "@/lib/push";

// Dashboard notifications: things that happened (new IVION data, Tijori
// changes, finished or failed processes). Kept in one small JSON file; the
// navbar bell reads it. Live states (SyncHub offline, update available,
// something running) are not stored: /api/notifications works them out.

export type NoteKind = "ivion" | "tijori" | "synchub" | "teams-create" | "teams-post" | "sync" | "mom";
export type NoteLevel = "info" | "success" | "warning" | "error";
export type Note = {
  id: string;
  at: string; // ISO: when it happened (the upload, the processing…), not when SyncHub noticed
  seen?: string; // ISO: when SyncHub noticed it
  kind: NoteKind;
  level: NoteLevel;
  title: string;
  body?: string;
  href?: string;
  key?: string; // same key within 6 hours = same event, not repeated
};

const FILE = "notifications.json";
const KEEP = 400;
const SAME_EVENT_MS = 6 * 60 * 60 * 1000;

// Oldest first, by when things happened.
export async function getNotes(): Promise<Note[]> {
  const s = await readJson<{ notes?: Note[] }>(FILE, {});
  // Upload/processed notes written before notes carried their real date may
  // be dated wrong (older data found later shown as "just now"): left out.
  const notes = (Array.isArray(s.notes) ? s.notes : []).filter((n) => n.seen || !(n.kind === "ivion" && /uploaded to|processed on/.test(n.title)));
  return notes.sort((a, b) => a.at.localeCompare(b.at));
}

// Adds notifications; never throws (a failed note must not break an import).
// Each item may say when it happened (`at`); without it, now. A time in the
// future or unreadable counts as now.
export async function notify(items: (Omit<Note, "id" | "at" | "seen"> & { at?: string | null })[]) {
  if (!items.length) return;
  try {
    const notes = await getNotes();
    const now = Date.now();
    const added: Note[] = [];
    for (const it of items) {
      if (it.key && [...notes, ...added].some((n) => n.key === it.key && now - Date.parse(n.at) < SAME_EVENT_MS)) continue;
      const t = it.at ? Date.parse(it.at) : NaN;
      added.push({
        ...it,
        title: it.title.slice(0, 160),
        body: it.body?.slice(0, 400),
        id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        at: new Date(Number.isFinite(t) && t <= now ? t : now).toISOString(),
        seen: new Date(now).toISOString(),
      });
    }
    notes.push(...added);
    notes.sort((a, b) => a.at.localeCompare(b.at));
    await writeJson(FILE, { notes: notes.slice(-KEEP) });
    // To the Android app too (when push is set up).
    await pushNotes(added).catch(() => {});
  } catch {
    // Notifications are best effort.
  }
}

// Short list for a note body: "A, B, C and 4 more".
export function listOf(names: string[], max = 3) {
  const u = [...new Set(names.filter(Boolean))];
  if (u.length <= max) return u.join(", ");
  return `${u.slice(0, max).join(", ")} and ${u.length - max} more`;
}
