import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { accountFor, emptyResult, getJobs, saveJobs, viewOf, type TeamJob } from "@/lib/teams-create-store";
import { MAIN_ACCOUNT, TRACKER_TEMPLATE, type TeamPerson } from "@/lib/teams-create-defaults";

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
  // A test team: the whole run, but only your own accounts are added (the
  // template's members are not copied), so nobody else is notified.
  if (b.test === true) {
    const jobs = await getJobs();
    if (jobs.some((j) => j.test && !["done", "failed"].includes(j.status))) {
      return NextResponse.json({ error: "A test team is already being made." }, { status: 409 });
    }
    const me = { name: "Paras Chauhan", email: MAIN_ACCOUNT, role: "owner" as const };
    const now = new Date().toISOString();
    const stamp = new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
    const job: TeamJob = {
      id: crypto.randomUUID(),
      no: "TEST",
      teamName: `P-TEST-SyncHub test ${stamp.replace(/[,:]/g, "")} - delete me`,
      kind: "single",
      test: true,
      teamMembers: [me],
      channels: [
        { name: "Managers", members: [me] },
        { name: "Modeling and QC", members: [me], tracker: "Time Tracker TEST.xlsx" },
      ],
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
  const no = str(b.no, 20);
  const teamName = str(b.teamName, 120);
  const kind = b.kind === "parent" ? "parent" : b.kind === "channel" ? "channel" : "single";
  if (!no || !/^P-/.test(teamName)) return NextResponse.json({ error: "The team name must start with P-." }, { status: 400 });
  const channels = (Array.isArray(b.channels) ? b.channels : [])
    .slice(0, 60)
    .map((c) => {
      const x = c as { name?: unknown; members?: unknown; tracker?: unknown };
      const tracker = str(x?.tracker, 80);
      return {
        name: str(x?.name, 50),
        members: people(x?.members),
        tracker: /^Time Tracker [\w.-]+\.xlsx$/.test(tracker) ? tracker : undefined,
      };
    })
    .filter((c) => c.name);

  const jobs = await getJobs();
  if (kind === "channel" && !channels.length) return NextResponse.json({ error: "No channel to add." }, { status: 400 });
  if (jobs.some((j) => j.no === no && !["done", "failed"].includes(j.status))) {
    return NextResponse.json({ error: "This project already has a request in progress." }, { status: 409 });
  }
  const now = new Date().toISOString();
  const job: TeamJob = {
    id: crypto.randomUUID(),
    no,
    teamName,
    kind,
    // A sub-project's channel goes straight to part 2 (the team exists).
    teamMembers: kind === "channel" ? [] : people(b.teamMembers),
    channels,
    status: kind === "channel" ? "channels" : "create",
    createdAt: now,
    updatedAt: now,
    step: kind === "channel" ? "Waiting for SyncHub in your main profile" : "Waiting for SyncHub in the paras.chauhan1 profile",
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
      return NextResponse.json({ waiting: waiting.map((j) => ({ id: j.id, account: accountFor(j.status), status: j.status })) });
    }
    const job = jobs.find((j) => (j.status === "create" || j.status === "channels") && accountFor(j.status) === account);
    if (!job) return NextResponse.json({ job: null });
    job.status = job.status === "create" ? "creating" : "adding";
    job.startedAt = new Date().toISOString();
    job.updatedAt = job.startedAt;
    await saveJobs(jobs);
    // Where the blank Time Tracker is, and the day the team is made (IST).
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    return NextResponse.json({ job: { ...job, trackerTemplate: TRACKER_TEMPLATE, trackerDate: today } });
  }

  return NextResponse.json({ jobs: jobs.slice(-20).map(viewOf) });
}
