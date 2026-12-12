import { readJson, writeJson } from "@/lib/synchub-store";

// Dashboard notifications: things that happened (new IVION data, Tijori
// changes, finished or failed processes). Kept in one small JSON file; the
// navbar bell reads it. Live states (SyncHub offline, update available,
// something running) are not stored: /api/notifications works them out.

export type NoteKind = "ivion" | "tijori" | "synchub" | "teams-create" | "teams-post" | "sync";
export type NoteLevel = "info" | "success" | "warning" | "error";
export type Note = {
  id: string;
  at: string; // ISO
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

export async function getNotes(): Promise<Note[]> {
  const s = await readJson<{ notes?: Note[] }>(FILE, {});
  return Array.isArray(s.notes) ? s.notes : [];
}

// Adds notifications; never throws (a failed note must not break an import).
export async function notify(items: Omit<Note, "id" | "at">[]) {
  if (!items.length) return;
  try {
    const notes = await getNotes();
    const now = Date.now();
    for (const it of items) {
      if (it.key && notes.some((n) => n.key === it.key && now - Date.parse(n.at) < SAME_EVENT_MS)) continue;
      notes.push({
        ...it,
        title: it.title.slice(0, 160),
        body: it.body?.slice(0, 400),
        id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        at: new Date().toISOString(),
      });
    }
    await writeJson(FILE, { notes: notes.slice(-KEEP) });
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
