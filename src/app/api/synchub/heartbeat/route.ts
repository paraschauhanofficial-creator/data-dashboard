import { NextResponse } from "next/server";
import { getPause } from "@/lib/synchub-pause";
import { announce } from "@/lib/snapshots";
import { authorize, readJson, writeJson, savePresence, type SourceState } from "@/lib/synchub-store";
import { slowMode } from "@/lib/usage-meter";
import { getJob } from "@/lib/teams-post-store";
import { getJobs as getTeamJobs, accountFor } from "@/lib/teams-create-store";
import { checkPushAlerts } from "@/lib/push-alerts";
import { dueDate, getMomStore, momWaiting } from "@/lib/mom-store";
import { ivionRefreshAsked } from "@/lib/ivion";

export const dynamic = "force-dynamic";

const STATES: SourceState[] = ["in", "out", "unknown", "off"];

// The SyncHub extension checks in here after its runs, when the dashboard wakes
// it, and at least every 2 hours: it is alive,
// whether a sync is running, and the sign-in state of each source.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "extension") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: {
    syncing?: boolean;
    version?: string;
    sources?: Record<string, string>;
    progress?: { step?: unknown; done?: unknown; total?: unknown } | null;
    wakeChannel?: boolean;
    jobs?: Record<string, unknown>;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const sources: Record<string, SourceState> = {};
  for (const [kind, state] of Object.entries(body.sources ?? {}).slice(0, 20)) {
    if (/^[a-z0-9_-]{1,32}$/.test(kind) && STATES.includes(state as SourceState)) {
      sources[kind] = state as SourceState;
    }
  }

  const p = body.progress;
  const progress =
    body.syncing === true && p && typeof p.step === "string"
      ? {
          step: p.step.slice(0, 80),
          done: Math.max(0, Math.floor(Number(p.done) || 0)),
          total: Math.max(0, Math.floor(Number(p.total) || 0)),
        }
      : null;

  // Slow mode: SyncHub has called a lot today; it keeps only its scheduled reads.
  const slow = await slowMode().catch(() => false);
  try {
    await savePresence({
      lastSeen: new Date().toISOString(),
      syncing: body.syncing === true,
      progress,
      version: String(body.version ?? "").slice(0, 20),
      sources,
      wake: body.wakeChannel === true,
      slow: slow || undefined,
    });
    // Each job's last result (shown on the SyncHub page), written only when it changed.
    if (body.jobs && typeof body.jobs === "object") {
      const jobs: Record<string, { at: string; ok: boolean; note?: string; next?: string }> = {};
      for (const [k, v] of Object.entries(body.jobs).slice(0, 20)) {
        const j = v as { at?: unknown; ok?: unknown; note?: unknown; next?: unknown };
        if (!/^[a-zA-Z]{2,20}$/.test(k) || !j || typeof j.at !== "string") continue;
        jobs[k] = { at: j.at.slice(0, 30), ok: j.ok === true, note: typeof j.note === "string" ? j.note.slice(0, 160) : undefined, next: typeof j.next === "string" ? j.next.slice(0, 30) : undefined };
      }
      const before = await readJson<Record<string, unknown>>("synchub-jobs.json", {});
      if (JSON.stringify(before) !== JSON.stringify(jobs)) await writeJson("synchub-jobs.json", jobs);
    }
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not record check-in" },
      { status: 500 }
    );
  }

  // Open pages update SyncHub's status when told (no polling).
  await announce(["presence"]);

  // Paused from the SyncHub page: SyncHub only learns that, and does nothing.
  const paused = await getPause().catch(() => null);
  if (paused) return NextResponse.json({ ok: true, paused });

  // New overdue / at-risk deliveries to the Android app (every 10 minutes at most).
  await checkPushAlerts();

  // Tell SyncHub when a Teams post is waiting for it.
  const job = await getJob().catch(() => null);
  // …and which Teams account a waiting "Create team" part needs.
  const teamJobs = await getTeamJobs().catch(() => []);
  const teamsCreate = teamJobs
    .filter((j) => j.status === "create" || j.status === "channels")
    .map((j) => accountFor(j.status));
  // …whether a MOM is waiting and whether IVION "Refresh now" was pressed, so
  // SyncHub doesn't have to ask /api/mom and /api/ivion/import on its own.
  // …and the "Sync now" buttons pressed on the SyncHub page.
  const [momStore, ivionRefresh, run] = await Promise.all([
    getMomStore().catch(() => null),
    ivionRefreshAsked().catch(() => null),
    readJson<Record<string, string>>("synchub-run.json", {}).catch(() => ({})),
  ]);
  const mom = momStore ? momWaiting(momStore) : null;
  // A MOM page button ("Make it now", "Share again") was pressed: start now.
  const due = momStore ? dueDate(Date.now(), momStore.settings) : null;
  const momAsked = !!(due && momStore?.days[due]?.runRequested);
  return NextResponse.json({ ok: true, teamsPost: job?.status === "queued", teamsCreate, mom, momAsked, ivionRefresh, run, slow });
}
