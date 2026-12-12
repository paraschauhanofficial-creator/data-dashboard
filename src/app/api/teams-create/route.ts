import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { accountFor, emptyResult, getJobs, saveJobs, viewOf, type TeamJob } from "@/lib/teams-create-store";
import type { TeamPerson } from "@/lib/teams-create-defaults";

export const dynamic = "force-dynamic";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const people = (v: unknown): TeamPerson[] =>
  (Array.isArray(v) ? v : [])
    .slice(0, 80)
    .map((x) => ({
      name: str(x?.name, 80),
      email: /^[^@\s]+@[^@\s]+$/.test(str(x?.email, 120)) ? str(x?.email, 120) : undefined,
      role: x?.role === "owner" ? ("owner" as const) : ("member" as const),
    }))
    .filter((x) => x.name);

// The dashboard asks for a team (POST) and follows progress (GET).
// SyncHub claims its part with GET ?claim=1&account=<its Teams account>.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status || 401 });
  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const no = str(b.no, 20);
  const teamName = str(b.teamName, 120);
  if (!no || !/^P-/.test(teamName)) return NextResponse.json({ error: "The team name must start with P-." }, { status: 400 });
  const channels = (Array.isArray(b.channels) ? b.channels : [])
    .slice(0, 60)
    .map((c) => ({ name: str((c as { name?: unknown })?.name, 50), members: people((c as { members?: unknown })?.members) }))
    .filter((c) => c.name);

  const jobs = await getJobs();
  if (jobs.some((j) => j.no === no && !["done", "failed"].includes(j.status))) {
    return NextResponse.json({ error: "A team for this project is already being created." }, { status: 409 });
  }
  const now = new Date().toISOString();
  const job: TeamJob = {
    id: crypto.randomUUID(),
    no,
    teamName,
    kind: b.kind === "parent" ? "parent" : "single",
    teamMembers: people(b.teamMembers),
    channels,
    status: "create",
    createdAt: now,
    updatedAt: now,
    step: "Waiting for SyncHub in the paras.chauhan1 profile",
    log: [],
    result: emptyResult(),
  };
  jobs.push(job);
  await saveJobs(jobs);
  return NextResponse.json({ ok: true, job: viewOf(job) });
}

export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok) return NextResponse.json({ error: "Unauthorized" }, { status: auth.status || 401 });
  const jobs = await getJobs();
  const url = new URL(req.url);

  if (auth.via === "extension") {
    const account = (url.searchParams.get("account") || "").toLowerCase();
    if (url.searchParams.get("claim") !== "1") {
      // What is waiting, and for which account.
      const waiting = jobs.filter((j) => j.status === "create" || j.status === "channels");
      return NextResponse.json({ waiting: waiting.map((j) => ({ id: j.id, account: accountFor(j.status) })) });
    }
    const job = jobs.find((j) => (j.status === "create" || j.status === "channels") && accountFor(j.status) === account);
    if (!job) return NextResponse.json({ job: null });
    job.status = job.status === "create" ? "creating" : "adding";
    job.startedAt = new Date().toISOString();
    job.updatedAt = job.startedAt;
    await saveJobs(jobs);
    return NextResponse.json({ job });
  }

  return NextResponse.json({ jobs: jobs.slice(-20).map(viewOf) });
}
