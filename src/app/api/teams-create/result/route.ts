import { NextResponse } from "next/server";
import { announce, publishAfter } from "@/lib/snapshots";
import { authorize } from "@/lib/synchub-store";
import { emptyResult, getJobs, saveJobs } from "@/lib/teams-create-store";
import { notify } from "@/lib/notifications";

export const dynamic = "force-dynamic";
// The saved results are rebuilt after the reply (lib/snapshots.ts): give it time.
export const maxDuration = 300;

const names = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 200).map((x) => String(x).slice(0, 160));
const merge = (a: string[], b: string[]) => [...new Set([...a, ...b])];

// SyncHub reports how its part went. release: it opened Teams and found it
// is signed in with the other account, so the part goes back in the queue.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "extension") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const jobs = await getJobs();
  const job = jobs.find((j) => j.id === b.id);
  if (!job) return NextResponse.json({ error: "Unknown job" }, { status: 404 });
  const now = new Date().toISOString();
  job.updatedAt = now;

  if (b.release) {
    job.status = job.status === "creating" ? "create" : job.status === "adding" ? "channels" : job.status;
    job.step = String(b.reason || "Waiting for SyncHub with the right Teams account").slice(0, 200);
    await saveJobs(jobs);
    return NextResponse.json({ ok: true });
  }

  // A run that was marked stopped (it went quiet) can still finish: take the
  // part it reports (creating / adding) instead of the "failed" mark.
  if (job.status === "failed" && b.ok && (b.stage === "creating" || b.stage === "adding")) job.status = b.stage;
  const r = job.result || emptyResult();
  job.result = {
    added: merge(r.added, names(b.added)),
    already: merge(r.already, names(b.already)),
    notFound: merge(r.notFound, names(b.notFound)),
    ambiguous: merge(r.ambiguous, names(b.ambiguous)),
    failed: merge(r.failed, names(b.failed)),
    error: b.ok ? undefined : String(b.error || "Failed").slice(0, 300),
  };
  if (!b.ok) {
    job.status = "failed";
    job.step = `Stopped: ${job.result.error}`;
  } else if (job.status === "creating") {
    job.status = job.channels.length ? "channels" : "done";
    job.step = job.channels.length ? "Team created. Waiting for SyncHub in your main profile to add channels" : "Team created";
  } else {
    job.status = "done";
    job.step = "Done";
  }
  job.log.push(`${now.slice(11, 19)} ${job.step}`);
  await saveJobs(jobs);
  // Tell the dashboard: done (and who was not added), stopped, or part 1 done.
  const missing = [...job.result.notFound, ...job.result.ambiguous, ...job.result.failed];
  if (job.status === "done")
    await notify([{ kind: "teams-create", level: missing.length ? "warning" : "success", title: `Team ready in Teams: ${job.teamName}`, body: missing.length ? `${missing.length} thing${missing.length === 1 ? "" : "s"} to do by hand: ${missing.slice(0, 3).join("; ")}${missing.length > 3 ? " …" : ""}` : "Team, channels, members and Time Tracker done", href: "/time-tracking", key: `tc-done-${job.id}` }]);
  else if (job.status === "failed")
    await notify([{ kind: "teams-create", level: "error", title: `Team creation stopped: ${job.teamName}`, body: job.result.error, href: "/time-tracking", key: `tc-fail-${job.id}-${(job.result.error || "").slice(0, 40)}` }]);
  else if (job.status === "channels")
    await notify([{ kind: "teams-create", level: "info", title: `Team created: ${job.teamName}`, body: "Your main profile now adds the channels", href: "/time-tracking", key: `tc-made-${job.id}` }]);
  publishAfter("teams");
  await announce(["teams-jobs"]);
  return NextResponse.json({ ok: true, status: job.status });
}
