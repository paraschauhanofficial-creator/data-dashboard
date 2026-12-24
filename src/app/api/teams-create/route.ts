import { NextResponse } from "next/server";
import { noteCreatorSignIn } from "@/lib/signins";
import { wakeSyncHub } from "@/lib/synchub-wake";
import { authorize } from "@/lib/synchub-store";
import { accountFor, emptyResult, getJobs, saveJobs, viewOf, type TeamJob } from "@/lib/teams-create-store";
import { TRACKER_TEMPLATE, noEndDot, type TeamPerson } from "@/lib/teams-create-defaults";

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
  // Run part 2 (channels, members, trackers) again for a request that stopped
  // after its team was made, or finished with things left to do. Channels
  // already there are reused; people already in are skipped.
  if (typeof b.retry === "string") {
    const jobs = await getJobs();
    const j = jobs.find((x) => x.id === b.retry);
    // A stopped request, or a finished one that still left channel work undone
    // (a channel Teams didn't make, people or a tracker not added).
    const leftOver = j && j.status === "done" && (j.result?.failed?.length ?? 0) > 0;
    if (!j || (j.status !== "failed" && !leftOver)) return NextResponse.json({ error: "Nothing to retry." }, { status: 400 });
    if (jobs.some((x) => x.no === j.no && x.id !== j.id && !["done", "failed"].includes(x.status))) {
      return NextResponse.json({ error: "This project already has a request in progress." }, { status: 409 });
    }
    j.status = "channels";
    j.kind = "channel";
    j.teamMembers = [];
    // Requests made before names were cleaned: a channel name ending with a
    // full stop can't be created in Teams ("Create is not available").
    j.channels = j.channels.map((c) => ({ ...c, name: noEndDot(c.name) }));
    j.result = emptyResult();
    j.startedAt = undefined;
    j.updatedAt = new Date().toISOString();
    j.step = "Trying the channels again: waiting for SyncHub in your main profile";
    j.log = [...j.log, `${new Date().toISOString().slice(11, 19)} Trying the channels again`].slice(-60);
    await saveJobs(jobs);
    await wakeSyncHub("teams-create");
    return NextResponse.json({ ok: true, job: viewOf(j) });
  }
  const no = str(b.no, 20);
  const kind = b.kind === "parent" ? "parent" : b.kind === "channel" ? "channel" : "single";
  // A new team's name never ends with a full stop. Adding a channel to a team
  // that exists keeps that team's name exactly as it is in Teams.
  const teamName = kind === "channel" ? str(b.teamName, 120) : noEndDot(str(b.teamName, 120));
  // Made by hand (project not in Tijori yet): any team name; otherwise the
  // team name starts with P- as every project team does.
  const manual = b.manual === true;
  if (!no || !teamName || (!manual && !/^P-/.test(teamName))) return NextResponse.json({ error: manual ? "Give the team a name." : "The team name must start with P-." }, { status: 400 });
  const channels = (Array.isArray(b.channels) ? b.channels : [])
    .slice(0, 60)
    .map((c) => {
      const x = c as { name?: unknown; members?: unknown; tracker?: unknown };
      const tracker = str(x?.tracker, 80);
      return {
        name: noEndDot(str(x?.name, 50)), // no full stop at the end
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
  await wakeSyncHub("teams-create");
  return NextResponse.json({ ok: true, job: viewOf(job) });
}

export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok) return NextResponse.json({ error: "Unauthorized" }, { status: auth.status || 401 });
  const jobs = await getJobs();
  const url = new URL(req.url);

  if (auth.via === "extension") {
    const account = (url.searchParams.get("account") || "").toLowerCase();
    // The creator profile says whether its Teams tab is signed in (SyncHub page).
    if (url.searchParams.has("signin")) await noteCreatorSignIn(url.searchParams.get("signin")).catch(() => {});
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
