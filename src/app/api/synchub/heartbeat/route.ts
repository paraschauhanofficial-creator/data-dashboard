import { NextResponse } from "next/server";
import { authorize, readJson, savePresence, type SourceState } from "@/lib/synchub-store";
import { getJob } from "@/lib/teams-post-store";
import { getJobs as getTeamJobs, accountFor } from "@/lib/teams-create-store";
import { checkPushAlerts } from "@/lib/push-alerts";
import { getMomStore, momWaiting } from "@/lib/mom-store";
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

  try {
    await savePresence({
      lastSeen: new Date().toISOString(),
      syncing: body.syncing === true,
      progress,
      version: String(body.version ?? "").slice(0, 20),
      sources,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not record check-in" },
      { status: 500 }
    );
  }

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
  const [mom, ivionRefresh, run] = await Promise.all([
    getMomStore().then((m) => momWaiting(m)).catch(() => null),
    ivionRefreshAsked().catch(() => null),
    readJson<Record<string, string>>("synchub-run.json", {}).catch(() => ({})),
  ]);
  return NextResponse.json({ ok: true, teamsPost: job?.status === "queued", teamsCreate, mom, ivionRefresh, run });
}
