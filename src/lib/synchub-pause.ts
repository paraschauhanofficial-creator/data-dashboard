import { readJson, writeJson } from "@/lib/synchub-store";

// "Pause SyncHub" on the dashboard's SyncHub page: every SyncHub, in every
// Chrome profile and computer, stops reading, posting and creating until it
// is resumed there. SyncHub hears it at its next check-in (or at once,
// through the instant wake).
export type Pause = { at: string; by: string } | null;
const FILE = "synchub-pause.json";

export async function getPause(): Promise<Pause> {
  const p = await readJson<{ paused?: Pause }>(FILE, {});
  return p.paused || null;
}
export async function setPause(on: boolean, by: string): Promise<Pause> {
  const paused: Pause = on ? { at: new Date().toISOString(), by } : null;
  await writeJson(FILE, { paused });
  return paused;
}
