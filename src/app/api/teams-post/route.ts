import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { getJob, saveJob, REPORT_CHANNEL, type TeamsJob } from "@/lib/teams-post-store";
import type { TeamsPost } from "@/lib/timetracking-teams";

export const dynamic = "force-dynamic";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

// The dashboard asks for a post (POST), and checks how it went (GET).
// SyncHub collects the queued post with GET ?claim=1.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status || 401 });

  let body: { post?: Partial<TeamsPost> };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const p = body.post || {};
  const post: TeamsPost = {
    title: str(p.title, 200),
    html: str(p.html, 40000),
    footerHtml: str(p.footerHtml, 4000),
    people: (Array.isArray(p.people) ? p.people : [])
      .slice(0, 120)
      .map((x) => ({ name: str(x?.name, 80).trim(), text: str(x?.text, 3000) }))
      .filter((x) => x.name),
    projects: Math.max(0, Math.floor(Number(p.projects) || 0)),
    omitted: Math.max(0, Math.floor(Number(p.omitted) || 0)),
  };
  if (!post.title || !post.html) return NextResponse.json({ error: "The post is empty." }, { status: 400 });

  const current = await getJob();
  if (current && (current.status === "queued" || current.status === "posting")) {
    return NextResponse.json(
      { error: "A report is already waiting to be posted. Wait for it to finish." },
      { status: 409 }
    );
  }
  const job: TeamsJob = {
    id: crypto.randomUUID(),
    status: "queued",
    createdAt: new Date().toISOString(),
    channel: REPORT_CHANNEL,
    post,
  };
  await saveJob(job);
  return NextResponse.json({ ok: true, id: job.id, channel: job.channel });
}

export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok) return NextResponse.json({ error: "Unauthorized" }, { status: auth.status || 401 });
  const job = await getJob();

  if (auth.via === "extension") {
    if (new URL(req.url).searchParams.get("claim") !== "1" || !job || job.status !== "queued") {
      return NextResponse.json({ job: null });
    }
    job.status = "posting";
    job.startedAt = new Date().toISOString();
    await saveJob(job);
    return NextResponse.json({ job });
  }

  // For the dashboard: how the last post went, without its content.
  return NextResponse.json({
    channel: REPORT_CHANNEL,
    job: job
      ? {
          id: job.id,
          status: job.status,
          createdAt: job.createdAt,
          startedAt: job.startedAt,
          finishedAt: job.finishedAt,
          title: job.post.title,
          channel: job.channel,
          result: job.result,
        }
      : null,
  });
}
