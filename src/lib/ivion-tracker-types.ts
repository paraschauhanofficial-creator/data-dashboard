import type { ViewSite } from "@/lib/ivion-view";

// IVION site tracker (IVION page, Now tab): every site from upload to deleted.
// SyncHub's reads move a site along by themselves; a stage, the bundle names
// and notes can also be set by hand. A stage set by hand holds until the
// site's datasets change (new data comes in), then the site goes back to what
// SyncHub sees, usually "Uploaded".

export const TRACK_STAGES = [
  { key: "uploaded", label: "Uploaded", short: "Uploaded" },
  { key: "processing", label: "Processing", short: "Processing" },
  { key: "processed", label: "Processed", short: "Processed" },
  { key: "added", label: "In dataset management", short: "In DM" },
  { key: "bundled", label: "Bundle created", short: "Bundled" },
  { key: "unloaded", label: "Bundle unloaded", short: "Unloaded" },
  { key: "deleted", label: "Site deleted", short: "Deleted" },
] as const;
export type TrackStage = (typeof TRACK_STAGES)[number]["key"];
export const STAGE_AT = Object.fromEntries(TRACK_STAGES.map((s, i) => [s.key, i])) as Record<TrackStage, number>;
export const isStage = (v: unknown): v is TrackStage => typeof v === "string" && v in STAGE_AT;

export type TrackNote = { id: string; text: string; by: string; at: string };
export type TrackBundle = { name: string; by: string; at: string };
export type TrackEntry = {
  // Set by hand; `fp` = the site's datasets when it was set.
  stage?: { key: TrackStage; by: string; at: string; fp: string } | null;
  last?: TrackBundle | null; // "last saved bundle", set by hand
  current?: TrackBundle | null; // "bundle in dataset management", set by hand
  seen?: Record<string, string>; // bundle name -> when SyncHub first saw it
  notes?: TrackNote[];
};
export type TrackerStore = { sites: Record<string, TrackEntry>; updatedAt?: string };

// The site's datasets, as one short string: changes when data comes in or leaves.
export function fingerprint(s: Pick<ViewSite, "datasets">): string {
  const keys = s.datasets.map((d) => d.key).sort();
  let h = 5381;
  for (const k of keys) for (let i = 0; i < k.length; i++) h = ((h << 5) + h + k.charCodeAt(i)) | 0;
  return `${keys.length}:${(h >>> 0).toString(36)}`;
}

// What SyncHub's reads say: the earliest stage any current dataset is at, so
// new data takes the site back to "Uploaded".
export function autoStage(s: Pick<ViewSite, "datasets" | "bundleState" | "bundles">): { stage: TrackStage; why: string } {
  const n = (f: (st: string) => boolean) => s.datasets.filter((d) => f(d.state)).length;
  const up = n((x) => x === "uploading" || x === "ready" || x === "failed");
  const proc = n((x) => x === "processing");
  const done = n((x) => x === "processed");
  const added = n((x) => x === "added");
  const plural = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
  if (up) {
    const failed = n((x) => x === "failed");
    return { stage: "uploaded", why: `${plural(up, "dataset")} uploaded${failed ? ` (${failed} failed)` : ""}, waiting for processing` };
  }
  if (proc) return { stage: "processing", why: `${plural(proc, "dataset")} processing` };
  if (done) return { stage: "processed", why: `${plural(done, "dataset")} processed, not in dataset management yet` };
  if (added) return { stage: "added", why: `${plural(added, "dataset")} in dataset management, not in a bundle` };
  const hasBundles = (s.bundles?.length || 0) > 0;
  if (!s.datasets.length && !hasBundles) return { stage: "uploaded", why: "No datasets on the site yet" };
  if (s.bundleState === "unloaded") return { stage: "unloaded", why: "Every dataset is in a bundle; the bundle is unloaded" };
  return { stage: "bundled", why: s.bundleState === "partly" ? "In bundles; some loaded, some unloaded" : "Every dataset is in a bundle" };
}

// The bundle SyncHub saw most recently (ties: IVION's list order).
export function newestSeen(entry: TrackEntry | undefined, names: string[]): { name: string; at: string } | null {
  let best: { name: string; at: string } | null = null;
  for (const n of names) {
    const at = entry?.seen?.[n];
    if (!at) continue;
    if (!best || Date.parse(at) > Date.parse(best.at)) best = { name: n, at };
  }
  if (!best && names[0]) best = { name: names[0], at: "" };
  return best;
}
