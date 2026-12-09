import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { getJob, saveJob } from "@/lib/teams-post-store";

export const dynamic = "force-dynamic";

const names = (v: unknown) =>
  (Array.isArray(v) ? v : []).slice(0, 120).map((x) => String(x).slice(0, 80));

// SyncHub reports how the post went.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "extension") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let body: { id?: string; ok?: boolean; error?: string; tagged?: unknown; untagged?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const job = await getJob();
  if (!job || job.id !== body.id) return NextResponse.json({ error: "Unknown post" }, { status: 404 });
  job.status = body.ok ? "posted" : "failed";
  job.finishedAt = new Date().toISOString();
  job.result = {
    tagged: names(body.tagged),
    untagged: names(body.untagged),
    error: body.ok ? undefined : String(body.error || "Posting failed").slice(0, 300),
  };
  await saveJob(job);
  return NextResponse.json({ ok: true });
}
