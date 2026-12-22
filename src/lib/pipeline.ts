import { readJson, writeJson } from "@/lib/synchub-store";
import { buildTodo, getTodoStore, tijoriDate } from "@/lib/todo";
import { buildTimeTracking } from "@/lib/timetracking";
import type { ProjectTodo } from "@/lib/todo-types";

// The pipeline: where every active project is, since when, and which
// deliveries are at risk. Stages come from the same checks as the To-do page.

import { STAGES, type PipelineData, type PipelineItem, type Risk, type StageKey } from "@/lib/pipeline-types";
export { STAGES };
export type { PipelineData, PipelineItem, Risk, StageKey };

type History = Record<string, { stage: StageKey; since: string; firstSeen: boolean }>;
const FILE = "pipeline.json";

const IST = 5.5 * 3_600_000;
const istDay = (ms: number) => new Date(ms + IST).toISOString().slice(0, 10);
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);

function stageOf(p: ProjectTodo, delivered: boolean): { stage: StageKey; why: string } {
  if (delivered) return { stage: "delivered", why: "Delivered" };
  const c = p.checks;
  if (c.data.state !== "done") {
    if (/not in production/i.test(c.data.why)) return { stage: "awaiting", why: c.data.why };
    return { stage: "processing", why: c.data.why };
  }
  if (c.navvis.state !== "done") return { stage: "bundling", why: c.navvis.why };
  if (c.revit.state !== "done") return { stage: "revit", why: c.revit.why };
  return { stage: "delivery", why: "Aligned; ready to deliver" };
}

// Days the rest of the pipeline usually takes, from this stage on.
function daysNeeded(stage: StageKey): number {
  const i = STAGES.findIndex((s) => s.key === stage);
  return STAGES.slice(i).reduce((n, s) => n + s.need, 0);
}

function riskOf(stage: StageKey, daysLeft: number | undefined): Risk | undefined {
  if (daysLeft === undefined || stage === "delivered") return undefined;
  const label = STAGES.find((s) => s.key === stage)!.label;
  if (daysLeft < 0) return { level: "overdue", why: `${-daysLeft} day${daysLeft === -1 ? "" : "s"} past the target date; still at ${label}` };
  const need = daysNeeded(stage);
  if (daysLeft < need)
    return { level: "risk", why: `${daysLeft === 0 ? "Due today" : daysLeft === 1 ? "Due tomorrow" : `Due in ${daysLeft} days`}; still at ${label}, which usually needs about ${need} more day${need === 1 ? "" : "s"}` };
  return { level: "ok", why: "On track" };
}

let cache: { at: number; body: PipelineData } | null = null;
export function dropPipelineCache() {
  cache = null;
}

export async function buildPipeline(maxAgeMs = 30_000): Promise<PipelineData> {
  if (cache && Date.now() - cache.at < maxAgeMs) return cache.body;
  const [todo, tt, store, hist] = await Promise.all([buildTodo(), buildTimeTracking(), getTodoStore(), readJson<History>(FILE, {})]);
  const byNo = new Map(tt.projects.map((p) => [p.no, p]));
  const now = Date.now();
  const today = istDay(now);
  const items: PipelineItem[] = [];
  let changed = false;

  for (const p of todo.projects) {
    const tp = byNo.get(p.no);
    const deliveredOn = tijoriDate(tp?.deliveredOn);
    const tick = store.delivered[p.no];
    const delivered = !!deliveredOn || (!!tick && (!p.target || tick.target === p.target));
    // Delivered long ago: off the board.
    if (deliveredOn && dayDiff(deliveredOn, today) > 14) continue;
    const { stage, why } = stageOf(p, delivered);

    let h = hist[p.no];
    if (!h || h.stage !== stage) {
      // First time seen: an awaiting project counts from the day Tijori added it.
      const added = tijoriDate(tp?.added);
      const start = !h && stage === "awaiting" && added ? `${added}T00:00:00.000Z` : !h && stage === "delivered" && deliveredOn ? `${deliveredOn}T00:00:00.000Z` : new Date(now).toISOString();
      h = { stage, since: start, firstSeen: !h && !(stage === "awaiting" && added) && !(stage === "delivered" && deliveredOn) };
      hist[p.no] = h;
      changed = true;
    }
    const days = Math.max(0, Math.floor((now - Date.parse(h.since)) / 86_400_000));
    const def = STAGES.find((s) => s.key === stage)!;
    const stuck = stage === "delivered" || !def.limit ? "no" : days > def.limit * 2 ? "very" : days > def.limit ? "long" : "no";
    const daysLeft = p.target ? dayDiff(today, p.target) : undefined;
    items.push({
      no: p.no,
      parent: p.parent,
      name: p.name,
      client: p.client,
      status: p.status,
      stage,
      why,
      since: h.since,
      firstSeen: h.firstSeen,
      days,
      stuck,
      target: p.target,
      daysLeft,
      risk: riskOf(stage, daysLeft),
      teamsOpen: p.checks.teams.state !== "done" ? p.checks.teams.why : undefined,
    });
  }

  // Forget projects no longer on the board.
  for (const k of Object.keys(hist)) if (!todo.projects.some((p) => p.no === k)) {
    delete hist[k];
    changed = true;
  }
  if (changed) await writeJson(FILE, hist).catch(() => {});

  const body: PipelineData = { updatedAt: new Date(now).toISOString(), items };
  cache = { at: Date.now(), body };
  return body;
}

// For the bell: deliveries overdue or at risk (built at most every 10 minutes).
export async function deliveryRisks(): Promise<PipelineItem[]> {
  // The saved Pipeline result when there is one (no rebuilding for the bell).
  const { readSnapshot } = await import("@/lib/snapshots");
  const data = (await readSnapshot<PipelineData>("pipeline")) || (await buildPipeline(10 * 60_000));
  return data.items.filter((i) => i.risk && i.risk.level !== "ok" && (i.daysLeft ?? 99) >= -30 && (i.daysLeft ?? 99) <= 14);
}
