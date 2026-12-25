import { after } from "next/server";
import { gunzipSync, gzipSync } from "zlib";
import { createHash } from "crypto";
import { adminSupabase, holdReads, readJson, writeJson } from "@/lib/synchub-store";
import { countSnapshot, flushUsage } from "@/lib/usage-meter";

// Saved results ("snapshots"): what each page shows, worked out once when
// SyncHub (or a person) changes something, and saved compressed in Supabase.
// Pages read them straight from Supabase (no Vercel call), only when they
// changed, and are told about changes through a Supabase Realtime message,
// so an open page costs nothing until there is something new.
//
//   snap/<name>.json.gz   the result, gzipped JSON
//   snap/index.json       { name: { v, at, kb } }, a few hundred bytes
//
// Signed-in, active users with two-factor can read snap/* (see
// supabase/snapshots-read.sql). Until that policy exists the pages fall back
// to the API routes, which return the same data.

export type SnapName = "dashboard" | "timetracking" | "ivion" | "ivion-projects" | "data" | "todo" | "pipeline" | "scope" | "board" | "projects";

// What changed → which saved results to rebuild.
export type Change = "tijori" | "ivion" | "drives" | "teams" | "todo" | "board" | "notes";
const AFTER: Record<Change, SnapName[]> = {
  // Order matters: the board and the projects list read the results before them.
  tijori: ["timetracking", "scope", "data", "ivion", "ivion-projects", "todo", "pipeline", "board", "projects", "dashboard"],
  ivion: ["ivion", "ivion-projects", "data", "todo", "pipeline", "board", "projects", "dashboard"],
  drives: ["data", "todo", "pipeline", "board", "projects"],
  teams: ["timetracking", "todo", "pipeline", "board", "projects", "dashboard"],
  todo: ["todo", "pipeline", "board", "projects"],
  board: ["board"],
  notes: ["dashboard"],
};

export const UPDATES_CHANNEL = "bs-updates";
// Why a saved result could not be built in this instance's last rebuild.
export const lastErrors: Record<string, string> = {};
const BUCKET = "synchub";
const INDEX = "snap/index.json";
export type SnapIndex = Record<string, { v: string; at: string; kb: number; h?: string }>;

// Imported lazily: each builder pulls in its own stores.
async function build(name: SnapName): Promise<unknown> {
  switch (name) {
    case "dashboard":
      return (await import("@/lib/dashboard")).buildDashboard();
    case "timetracking": {
      const tt = await (await import("@/lib/timetracking")).buildTimeTracking();
      return { ...tt, now: new Date().toISOString() };
    }
    case "ivion": {
      const view = await (await import("@/lib/ivion-view")).buildIvionView();
      // Site tracker: note bundles SyncHub has not seen before ("last saved bundle").
      await (await import("@/lib/ivion-tracker")).noteBundles(view).catch(() => {});
      return view;
    }
    case "ivion-projects":
      return { projects: await (await import("@/lib/ivion")).ivionByProject() };
    case "data": {
      const d = await import("@/lib/data-overview");
      d.dropDataCache();
      return d.dataOverview();
    }
    case "todo": {
      const t = await import("@/lib/todo");
      t.dropTodoCache();
      return t.buildTodo();
    }
    case "pipeline": {
      const p = await import("@/lib/pipeline");
      p.dropPipelineCache();
      return p.buildPipeline(0);
    }
    case "scope":
      return { projects: await (await import("@/lib/scope-map")).scopeMap() };
    case "board":
      return (await import("@/lib/board")).buildBoard();
    case "projects":
      return (await import("@/lib/projects-view")).buildProjects();
  }
}

// What a result says, leaving out when it was worked out.
const VOLATILE = new Set(["now", "updatedAt", "generatedAt"]);
function contentHash(data: unknown): string {
  const json = JSON.stringify(data, (k, v) => (VOLATILE.has(k) ? undefined : v));
  return createHash("sha1").update(json).digest("hex");
}

async function save(name: SnapName, data: unknown): Promise<{ v: string; kb: number }> {
  const gz = gzipSync(Buffer.from(JSON.stringify(data)));
  const { error } = await adminSupabase.storage
    .from(BUCKET)
    .upload(`snap/${name}.json.gz`, gz, { upsert: true, contentType: "application/octet-stream", cacheControl: "0" });
  if (error) throw new Error(error.message);
  countSnapshot(gz.length);
  return { v: Date.now().toString(36), kb: Math.round(gz.length / 102.4) / 10 };
}

export async function announce(names: string[]) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !names.length) return;
  await fetch(`${url}/realtime/v1/api/broadcast`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    // Says only which pages changed; the data itself stays behind the login.
    body: JSON.stringify({ messages: [{ topic: UPDATES_CHANNEL, event: "updated", payload: { names } }] }),
    signal: AbortSignal.timeout(4000),
  }).catch(() => {});
}

// Rebuilds now (awaited). Returns what was saved.
export async function rebuild(names: SnapName[]): Promise<SnapIndex> {
  holdReads(true);
  try {
    return await rebuildInner(names);
  } finally {
    holdReads(false);
  }
}
async function rebuildInner(names: SnapName[]): Promise<SnapIndex> {
  const index = await readJson<SnapIndex>(INDEX, {});
  const done: string[] = [];
  // Most results are independent and built side by side (they share each
  // store read); the board and the projects list read those, so they go last.
  const wanted = [...new Set(names)];
  const later: SnapName[] = ["board", "projects"];
  const one = async (name: SnapName) => {
    try {
      const data = await build(name);
      // Later results in this rebuild (the board, projects) read this one fresh.
      serverCopies.set(name, { at: Date.now(), data });
      // Unchanged (apart from its time stamp): not saved again, and pages are
      // not told, so no device downloads it again.
      const h = contentHash(data);
      if (index[name]?.h === h) return;
      const r = await save(name, data);
      index[name] = { v: r.v, at: new Date().toISOString(), kb: r.kb, h };
      done.push(name);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`snapshot ${name}:`, msg);
      lastErrors[name] = msg.slice(0, 200);
    }
  };
  await Promise.all(wanted.filter((n) => !later.includes(n)).map(one));
  for (const n of later) if (wanted.includes(n)) await one(n);
  if (done.length) {
    await writeJson(INDEX, index);
    await announce(done);
  }
  await flushUsage();
  return index;
}

// Changes arriving close together (a SyncHub read sends several) are
// rebuilt once: the work starts 3 s after the first one, after the response
// has gone (waiting costs no CPU).
let queued = new Set<SnapName>();
let timer: Promise<void> | null = null;

export function publishAfter(...changes: Change[]) {
  for (const c of changes) for (const n of AFTER[c]) queued.add(n);
  if (timer) return;
  timer = new Promise<void>((res) => setTimeout(res, 3000)).then(async () => {
    const names = [...queued];
    queued = new Set();
    timer = null;
    await rebuild(names);
  });
  const t = timer;
  try {
    after(() => t);
  } catch {
    // Not inside a request (a script): the promise still runs.
  }
}

export async function getIndex(): Promise<SnapIndex> {
  return readJson<SnapIndex>(INDEX, {});
}

export const ALL_SNAPSHOTS: SnapName[] = ["timetracking", "scope", "data", "ivion", "ivion-projects", "todo", "pipeline", "board", "projects", "dashboard"];

// A saved result read on the server (e.g. for the notification bell), kept
// for a minute in this instance.
const serverCopies = new Map<string, { at: number; data: unknown }>();
export async function readSnapshot<T>(name: SnapName): Promise<T | null> {
  const hit = serverCopies.get(name);
  if (hit && Date.now() - hit.at < 60_000) return hit.data as T;
  const { data, error } = await adminSupabase.storage.from(BUCKET).download(`snap/${name}.json.gz`, { cacheNonce: String(Date.now()) });
  if (error || !data) return null;
  try {
    const parsed = JSON.parse(gunzipSync(Buffer.from(await data.arrayBuffer())).toString()) as T;
    serverCopies.set(name, { at: Date.now(), data: parsed });
    return parsed;
  } catch {
    return null;
  }
}

// The saved result if there is one, else worked out now (first setup).
export async function readOrBuild<T>(name: SnapName): Promise<T> {
  return ((await readSnapshot<T>(name)) ?? ((await build(name)) as T));
}
