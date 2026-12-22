import { NextResponse } from "next/server";
import { wakeSyncHub } from "@/lib/synchub-wake";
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

  let body: { posts?: Partial<TeamsPost>[]; action?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  // A blocked post: Continue (SyncHub tries again) or Cancel.
  if (body.action === "continue" || body.action === "cancel") {
    const cur = await getJob();
    if (!cur || cur.status !== "blocked") return NextResponse.json({ error: "No post is waiting for you." }, { status: 409 });
    if (body.action === "continue") {
      cur.status = "queued";
      cur.createdAt = new Date().toISOString();
      cur.result = undefined;
      await saveJob(cur);
      await wakeSyncHub("teams-post");
    } else {
      cur.status = "failed";
      cur.finishedAt = new Date().toISOString();
      cur.result = { tagged: [], untagged: [], error: "Cancelled" };
      await saveJob(cur);
    }
    return NextResponse.json({ ok: true, status: cur.status });
  }
  const posts: TeamsPost[] = (Array.isArray(body.posts) ? body.posts : []).slice(0, 12).map((p) => ({
    title: str(p?.title, 200),
    html: str(p?.html, 40000),
    tags: (Array.isArray(p?.tags) ? p.tags : [])
      .slice(0, 150)
      .map((t) => ({ token: str(t?.token, 20), name: str(t?.name, 80).trim() }))
      .filter((t) => /^\[\[TAG\d+\]\]$/.test(t.token) && t.name),
  }));
  if (!posts.length || posts.some((p) => !p.title || !p.html)) {
    return NextResponse.json({ error: "The post is empty." }, { status: 400 });
  }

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
    posts,
  };
  await saveJob(job);
  await wakeSyncHub("teams-post");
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
          title: job.posts[0]?.title || "",
          parts: job.posts.length,
          channel: job.channel,
          result: job.result,
        }
      : null,
  });
}
