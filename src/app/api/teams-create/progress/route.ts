import { NextResponse } from "next/server";
import { announce } from "@/lib/snapshots";
import { authorize } from "@/lib/synchub-store";
import { getJobs, saveJobs } from "@/lib/teams-create-store";
import { notify } from "@/lib/notifications";

export const dynamic = "force-dynamic";

// SyncHub reports each step while it works, so the dashboard can show it.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "extension") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const jobs = await getJobs();
  const job = jobs.find((j) => j.id === b.id);
  if (!job) return NextResponse.json({ error: "Unknown job" }, { status: 404 });
  if (typeof b.step === "string") {
    job.step = b.step.slice(0, 200);
    job.log.push(`${new Date().toISOString().slice(11, 19)} ${job.step}`);
    job.log = job.log.slice(-60);
  }
  job.updatedAt = new Date().toISOString();
  await saveJobs(jobs);
  if (typeof b.step === "string" && /could not start/i.test(b.step))
    await notify([{ kind: "teams-create", level: "warning", title: `Team creation can't start: ${job.teamName}`, body: b.step.slice(0, 300), href: "/time-tracking", key: `tc-start-${job.id}` }]);
  // Open pages update the request at once (no polling).
  await announce(["teams-jobs"]);
  return NextResponse.json({ ok: true });
}
