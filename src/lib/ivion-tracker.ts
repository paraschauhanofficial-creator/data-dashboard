import { readJson, writeJson } from "@/lib/synchub-store";
import type { IvionView } from "@/lib/ivion-view";
import { isStage, type TrackEntry, type TrackerStore } from "@/lib/ivion-tracker-types";

// The site tracker's own file: stages, bundle names and notes set by hand,
// and when SyncHub first saw each bundle (for "last saved bundle").
const FILE = "ivion-tracker.json";
const MAX_NOTES = 60;

export async function getTracker(): Promise<TrackerStore> {
  const s = await readJson<TrackerStore>(FILE, { sites: {} });
  return s && typeof s === "object" && s.sites ? s : { sites: {} };
}

async function save(s: TrackerStore) {
  s.updatedAt = new Date().toISOString();
  await writeJson(FILE, s);
}

// After each IVION read (the "ivion" saved result is rebuilt): note bundles
// SyncHub has not seen before. Written only when there is a new one.
export async function noteBundles(view: IvionView) {
  const store = await getTracker();
  const now = new Date().toISOString();
  let changed = false;
  const all = [...view.projects.flatMap((p) => [...p.sites, ...p.subs.flatMap((s) => s.sites)]), ...view.unlinked];
  for (const s of all) {
    for (const b of s.bundles || []) {
      const e = (store.sites[s.name] ||= {});
      e.seen ||= {};
      if (!e.seen[b.name]) {
        e.seen[b.name] = now;
        changed = true;
      }
    }
  }
  if (changed) await save(store);
}

export type TrackAction =
  | { action: "stage"; site: string; stage: string | null; fp: string }
  | { action: "bundle"; site: string; which: "last" | "current"; name: string | null }
  | { action: "note"; site: string; text: string }
  | { action: "unnote"; site: string; id: string };

const clean = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export async function applyTrack(a: TrackAction, by: string): Promise<TrackEntry | { error: string }> {
  const site = clean(a.site, 300);
  if (!site) return { error: "No site" };
  const store = await getTracker();
  const e: TrackEntry = (store.sites[site] ||= {});
  const at = new Date().toISOString();
  if (a.action === "stage") {
    if (a.stage === null) e.stage = null;
    else if (isStage(a.stage)) e.stage = { key: a.stage, by, at, fp: clean(a.fp, 40) };
    else return { error: "Unknown stage" };
  } else if (a.action === "bundle") {
    if (a.which !== "last" && a.which !== "current") return { error: "Unknown bundle field" };
    const name = clean(a.name, 200);
    e[a.which] = name ? { name, by, at } : null;
  } else if (a.action === "note") {
    const text = String(a.text ?? "").trim().slice(0, 2000);
    if (!text) return { error: "Empty note" };
    e.notes = [...(e.notes || []), { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text, by, at }].slice(-MAX_NOTES);
  } else if (a.action === "unnote") {
    e.notes = (e.notes || []).filter((n) => n.id !== a.id);
  } else return { error: "Unknown action" };
  await save(store);
  return e;
}
