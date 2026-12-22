import { readJson, writeJson } from "@/lib/synchub-store";
import { buildTimeTracking } from "@/lib/timetracking";
import { getIvionStoreRecent, isStaleIvionNote, ivionByProject, type IvSiteSummary } from "@/lib/ivion";
import { getJobs } from "@/lib/teams-create-store";
import { getNotes } from "@/lib/notifications";
import {
  CHECKS,
  type Check,
  type CheckKey,
  type DeliveryTodo,
  type IvionTodo,
  type ProjectTodo,
  type Repeat,
  type TaskTodo,
  type TodoData,
} from "@/lib/todo-types";

// The To-do page. Project checks are worked out each time from what SyncHub
// read (Tijori, IVION, Teams); what people tick or add is kept here, in the
// private "synchub" bucket, one list for the whole team.

type Mark = { by: string; at: string };
type TodoStore = {
  checks: Record<string, Partial<Record<CheckKey, Mark>>>; // ticked by hand, per project
  delivered: Record<string, Mark & { target: string }>; // per project, for that target date
  seen: Record<string, Mark>; // IVION updates handled
  tasks: TaskTodo[];
};

const FILE = "todo.json";
const empty = (): TodoStore => ({ checks: {}, delivered: {}, seen: {}, tasks: [] });

export async function getTodoStore(): Promise<TodoStore> {
  const s = await readJson<Partial<TodoStore>>(FILE, {});
  return { ...empty(), ...s, tasks: Array.isArray(s.tasks) ? s.tasks : [] };
}
export async function saveTodoStore(s: TodoStore) {
  // Keep the file small: handled IVION updates for 30 days, done one-off tasks for 30 days.
  const cutoff = Date.now() - 30 * 86_400_000;
  for (const [k, v] of Object.entries(s.seen)) if (Date.parse(v.at) < cutoff) delete s.seen[k];
  s.tasks = s.tasks.filter((t) => !(t.repeat === "none" && t.done && Date.parse(t.done.at) < cutoff)).slice(0, 300);
  await writeJson(FILE, s);
}

// ---------- dates (India time) ----------

const IST = 5.5 * 3_600_000;
const istDay = (ms: number) => new Date(ms + IST).toISOString().slice(0, 10);
const today = () => istDay(Date.now());
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
// Tijori writes "18 Dec 2026"; also takes ISO dates.
export function tijoriDate(v?: string): string | undefined {
  if (!v) return undefined;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const m = /^(\d{1,2})\s+([A-Za-z]{3,4})\w*\s+(\d{4})$/.exec(v.trim());
  if (!m) return undefined;
  const mo = MONTHS[m[2].toLowerCase()];
  if (!mo) return undefined;
  return `${m[3]}-${String(mo).padStart(2, "0")}-${String(+m[1]).padStart(2, "0")}`;
}

// A repeating task counts as done only for the current day / week.
function stillDone(t: TaskTodo, now = Date.now()): boolean {
  if (!t.done) return false;
  if (t.repeat === "none") return true;
  const doneDay = istDay(Date.parse(t.done.at));
  if (t.repeat === "daily" || t.repeat === "weekdays") return doneDay === istDay(now);
  // weekly: since this Monday (India time)
  const d = new Date(now + IST);
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return doneDay >= monday.toISOString().slice(0, 10);
}

// ---------- the checks ----------

const NOT_IN_PRODUCTION = /await|not started|on hold|pending|new/i;
const AWAITING = /await/i;

function dataCheck(status: string, sites: IvSiteSummary[]): Check {
  if (!status || NOT_IN_PRODUCTION.test(status)) return { state: "open", auto: true, why: `Not in production yet${status ? ` (${status})` : ""}` };
  const up = sites.reduce((n, s) => n + s.uploading, 0);
  const ready = sites.reduce((n, s) => n + s.ready, 0);
  const proc = sites.reduce((n, s) => n + s.processing, 0);
  if (up) return { state: "open", auto: true, why: `${up} dataset${up === 1 ? "" : "s"} still uploading to IVION` };
  if (ready) return { state: "open", auto: true, why: `${ready} dataset${ready === 1 ? "" : "s"} uploaded, not processed` };
  if (proc) return { state: "open", auto: true, why: `${proc} processing task${proc === 1 ? "" : "s"} running in IVION` };
  return { state: "done", auto: true, why: sites.length ? "In production, nothing pending in IVION" : "In production (no IVION site linked)" };
}

// NavVis aligned: from SyncHub's IVION read. Done once every dataset that came
// in has been processed and put in a bundle in dataset management (the bundle
// may be loaded or unloaded since). With no IVION site linked, a project past
// Awaiting Data counts as done (its data came before IVION was tracked).
function navvisCheck(status: string, sites: IvSiteSummary[]): Check {
  if (!sites.length) {
    if (status && !AWAITING.test(status)) return { state: "done", auto: true, why: `${status}, no IVION site linked` };
    return { state: "open", auto: true, why: "No IVION site linked yet" };
  }
  const sum = (k: "uploading" | "ready" | "processing" | "toDownload" | "toAlign") => sites.reduce((n, s) => n + s[k], 0);
  const up = sum("uploading"), ready = sum("ready"), proc = sum("processing"), notAdded = sum("toDownload"), noBundle = sum("toAlign");
  const n = (x: number, one: string, many = one + "s") => `${x} ${x === 1 ? one : many}`;
  if (up) return { state: "open", auto: true, why: `${n(up, "dataset")} uploading to IVION` };
  if (ready) return { state: "open", auto: true, why: `${n(ready, "dataset")} waiting for processing` };
  if (proc) return { state: "open", auto: true, why: `${n(proc, "processing task")} running` };
  if (notAdded) return { state: "open", auto: true, why: `${n(notAdded, "processed dataset")} to download & align` };
  if (noBundle) return { state: "open", auto: true, why: `${n(noBundle, "dataset")} aligned, not in a bundle yet` };
  if (sites.every((s) => s.live === "empty")) return { state: "open", auto: true, why: "No data in IVION yet" };
  const live = sites.filter((s) => s.live === "live");
  const panos = live.reduce((x, s) => x + s.panoramas, 0);
  return {
    state: "done",
    auto: true,
    why: live.length ? `Aligned and bundled, ${panos} panos live` : "Aligned and bundled (bundle unloaded)",
  };
}

// Revit aligned: from Tijori. Done once the project has moved past Awaiting Data
// (In Production, Production Done, Delivered, on hold after starting…).
function revitCheck(status: string): Check {
  if (!status) return { state: "open", auto: true, why: "No Tijori status yet" };
  if (AWAITING.test(status)) return { state: "open", auto: true, why: `Waiting for data (${status})` };
  return { state: "done", auto: true, why: `Tijori: ${status}` };
}

function teamsCheck(no: string, teamState: string, teamName: string | undefined, channelGaps: Map<string, string>): Check {
  const gap = channelGaps.get(no);
  if (gap) return { state: "open", auto: true, why: gap };
  if (teamState === "active") return { state: "done", auto: true, why: no.includes("-") && teamName ? `In ${teamName}` : teamName ? `Team ${teamName}` : "Team in Teams" };
  if (teamState === "archived") return { state: "open", auto: true, why: "Its team is archived" };
  if (teamState === "unknown") return { state: "open", auto: true, why: "Teams not read yet" };
  return { state: "open", auto: true, why: "No team in Teams yet" };
}

// ---------- build ----------

let cache: { at: number; body: TodoData } | null = null;
export function dropTodoCache() {
  cache = null;
}

export async function buildTodo(): Promise<TodoData> {
  if (cache && Date.now() - cache.at < 20_000) return cache.body;

  const [tt, ivion, jobs, allNotes, store, ivStore] = await Promise.all([
    buildTimeTracking(),
    ivionByProject().catch(() => ({}) as Record<string, IvSiteSummary[]>),
    getJobs().catch(() => []),
    getNotes().catch(() => []),
    getTodoStore(),
    getIvionStoreRecent(30_000).catch(() => null),
  ]);
  const notes = allNotes.filter((n) => !isStaleIvionNote(n, ivStore));

  // Sub-project channels a team request could not make (from its leftovers).
  const channelGaps = new Map<string, string>();
  for (const j of jobs) {
    for (const f of j.result?.failed || []) {
      const m = /^\s*(\d+-\d+)\b/.exec(f);
      if (m && /channel/i.test(f)) channelGaps.set(m[1], /did not create|missing|not found/i.test(f) ? `Channel not made in ${j.teamName}` : f.slice(0, 120));
    }
  }

  const now = today();
  const projects: ProjectTodo[] = [];
  const deliveries: DeliveryTodo[] = [];

  for (const p of tt.projects.filter((x) => x.source === "active")) {
    // A sub-project with no site of its own uses its main project's sites.
    const sites = ivion[p.no] || (p.parent ? ivion[p.parent] : undefined) || [];
    const auto: Record<CheckKey, Check> = {
      data: dataCheck(p.status || "", sites),
      navvis: navvisCheck(p.status || "", sites),
      revit: revitCheck(p.status || ""),
      teams: teamsCheck(p.no, p.teamState, p.teamName, channelGaps),
    };
    const marks = store.checks[p.no] || {};
    for (const c of CHECKS) {
      const m = marks[c.key];
      if (m && auto[c.key].state !== "done") auto[c.key] = { state: "done", auto: false, why: "Ticked by hand", by: m.by, at: m.at };
    }
    const target = tijoriDate(p.target);
    const done = CHECKS.every((c) => auto[c.key].state === "done");
    projects.push({ no: p.no, parent: p.parent || undefined, name: p.name || p.no, client: p.client, status: p.status, target, checks: auto, done });

    // Deliveries: overdue (up to 30 days back, not delivered in Tijori) to 7 days ahead.
    if (target && !tijoriDate(p.deliveredOn)) {
      const left = daysBetween(now, target);
      if (left <= 7 && left >= -30) {
        const d = store.delivered[p.no];
        deliveries.push({
          no: p.no,
          name: p.name || p.no,
          client: p.client,
          status: p.status,
          pm: p.team?.pm,
          target,
          daysLeft: left,
          ready: CHECKS.filter((c) => auto[c.key].state === "done").length,
          delivered: d && d.target === target ? { by: d.by, at: d.at } : undefined,
        });
      }
    }
  }
  const order = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  projects.sort((a, b) => order(a.parent || a.no, b.parent || b.no) || order(a.no, b.no));
  deliveries.sort((a, b) => a.daysLeft - b.daysLeft || order(a.no, b.no));

  // New in IVION: uploads and processing from the last 7 days.
  const since = Date.now() - 7 * 86_400_000;
  const ivionItems: IvionTodo[] = notes
    .filter((n) => n.kind === "ivion" && Date.parse(n.at) >= since && /dataset|site/i.test(n.title) && !/read finished|signed out|sign in/i.test(n.title))
    .map((n) => {
      const m = /^(.*?)\s+(?:to|on|in)\s+(.+)$/.exec(n.title);
      const site = m ? m[2] : "";
      const no = Object.entries(ivion).find(([, list]) => list.some((s) => s.site === site))?.[0];
      const proj = no ? projects.find((p) => p.no === no) : undefined;
      return {
        id: n.id,
        at: n.at,
        site: site || "IVION",
        project: proj ? `${proj.no} ${proj.name}` : undefined,
        text: m ? m[1] : n.title,
        detail: n.body ? n.body.slice(0, 160) : undefined,
        seen: store.seen[n.id],
      };
    })
    .sort((a, b) => b.at.localeCompare(a.at));

  const tasks = store.tasks
    .map((t) => (stillDone(t) ? t : { ...t, done: undefined }))
    .sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (a.due || "9").localeCompare(b.due || "9") || b.createdAt.localeCompare(a.createdAt));

  const body: TodoData = { updatedAt: new Date().toISOString(), projects, deliveries, ivion: ivionItems, tasks };
  cache = { at: Date.now(), body };
  return body;
}

// ---------- changes ----------

const REPEATS: Repeat[] = ["none", "daily", "weekdays", "weekly"];
const KEYS = CHECKS.map((c) => c.key);

export async function changeTodo(body: Record<string, unknown>, who: string): Promise<{ ok: true } | { error: string }> {
  const s = await getTodoStore();
  const at = new Date().toISOString();
  const done = body.done === true;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

  switch (body.action) {
    case "check": {
      const no = str(body.no, 40);
      const key = body.key as CheckKey;
      if (!no || !KEYS.includes(key)) return { error: "Unknown check" };
      const m = { ...(s.checks[no] || {}) };
      if (done) m[key] = { by: who, at };
      else delete m[key];
      s.checks[no] = m;
      break;
    }
    case "delivered": {
      const no = str(body.no, 40);
      if (!no) return { error: "Unknown project" };
      if (done) {
        const d = (await buildTodo()).deliveries.find((x) => x.no === no);
        if (!d) return { error: "This delivery is no longer on the list" };
        s.delivered[no] = { by: who, at, target: d.target };
      } else delete s.delivered[no];
      break;
    }
    case "seen": {
      const id = str(body.id, 80);
      if (!id) return { error: "Unknown update" };
      if (done) s.seen[id] = { by: who, at };
      else delete s.seen[id];
      break;
    }
    case "task-add": {
      const text = str(body.text, 200);
      if (!text) return { error: "Write the task first" };
      const repeat = REPEATS.includes(body.repeat as Repeat) ? (body.repeat as Repeat) : "none";
      const due = /^\d{4}-\d{2}-\d{2}$/.test(String(body.due || "")) ? String(body.due) : undefined;
      s.tasks.unshift({ id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, text, repeat, due, createdBy: who, createdAt: at });
      break;
    }
    case "task-done": {
      const t = s.tasks.find((x) => x.id === body.id);
      if (!t) return { error: "Task not found" };
      t.done = done ? { by: who, at } : undefined;
      break;
    }
    case "task-comment": {
      const t = s.tasks.find((x) => x.id === body.id);
      if (!t) return { error: "Task not found" };
      const text = str(body.text, 1000);
      if (!text) return { error: "Write the comment first" };
      t.comments = [...(t.comments || []), { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, by: who, at, text }].slice(-100);
      break;
    }
    case "task-comment-delete": {
      const t = s.tasks.find((x) => x.id === body.id);
      if (!t || !t.comments?.some((c) => c.id === body.commentId)) return { error: "Comment not found" };
      t.comments = t.comments.filter((c) => c.id !== body.commentId);
      break;
    }
    case "task-delete": {
      const before = s.tasks.length;
      s.tasks = s.tasks.filter((x) => x.id !== body.id);
      if (s.tasks.length === before) return { error: "Task not found" };
      break;
    }
    default:
      return { error: "Unknown action" };
  }
  await saveTodoStore(s);
  dropTodoCache();
  return { ok: true };
}
