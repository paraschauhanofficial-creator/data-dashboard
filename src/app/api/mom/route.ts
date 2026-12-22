import { NextResponse } from "next/server";
import { wakeSyncHub } from "@/lib/synchub-wake";
import { authorize } from "@/lib/synchub-store";
import { notify } from "@/lib/notifications";
import {
  CLAIM_MS,
  DEFAULT_SETTINGS,
  dmy,
  dueDate,
  emptyDay,
  fileNameFor,
  getMomStore,
  longDate,
  markMissed,
  nextWorkday,
  saveMomStore,
  type MomDay,
  type MomStore,
} from "@/lib/mom-store";

export const dynamic = "force-dynamic";

const pretty = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

async function sayMissed(s: MomStore, now: number) {
  const missed = markMissed(s, now);
  if (!missed.length) return false;
  await notify(
    missed.map((d) => ({
      kind: "mom" as const,
      level: "warning" as const,
      title: `No MOM for ${pretty(d.date)}`,
      body: d.error ? `It could not be made: ${d.error}` : "The meeting's recap was not found before the next meeting. Make this one by hand if it is needed.",
      href: "/mom",
      key: `mom-missed-${d.date}`,
    }))
  );
  return true;
}

// GET — the dashboard: settings, every day and the day that is due.
//        SyncHub (?claim=1): the MOM to make now, if any.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok) return NextResponse.json({ error: "Unauthorized" }, { status: auth.status || 401 });
  const now = Date.now();
  const s = await getMomStore();
  let changed = await sayMissed(s, now);
  const due = dueDate(now, s.settings);

  if (auth.via === "extension" && new URL(req.url).searchParams.get("claim")) {
    if (changed) await saveMomStore(s);
    // "why" tells SyncHub whether to stop for the day ("done") or try later.
    if (!s.settings.enabled || !due) return NextResponse.json({ job: null, why: "notDue" });
    const day: MomDay = s.days[due] || emptyDay(due);
    if (["shared", "skipped", "manual", "missed"].includes(day.status)) return NextResponse.json({ job: null, why: "done" });
    if (day.status === "failed" && !day.runRequested) return NextResponse.json({ job: null, why: "failed" });
    if (day.claimedAt && now - Date.parse(day.claimedAt) < CLAIM_MS && day.status === "working") return NextResponse.json({ job: null, why: "busy" });
    const resume = day.status === "built" || (day.fileId && day.orgUrl) ? { fileId: day.fileId, webUrl: day.webUrl } : null;
    day.claimedAt = new Date(now).toISOString();
    if (day.status !== "built") day.status = "working";
    day.runRequested = undefined;
    day.updatedAt = day.claimedAt;
    s.days[due] = day;
    await saveMomStore(s);
    const next = nextWorkday(due);
    return NextResponse.json({
      job: {
        date: due,
        dmy: dmy(due),
        dateLong: longDate(due),
        fileName: fileNameFor(due),
        followUpFor: next,
        followDmy: dmy(next),
        account: s.settings.account,
        recapChat: s.settings.recapChat,
        postChat: s.settings.postChat,
        resume,
      },
    });
  }

  if (auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (changed) await saveMomStore(s);
  changed = false;
  const days = Object.values(s.days).sort((a, b) => b.date.localeCompare(a.date));
  return NextResponse.json({ settings: s.settings, days, due, dueFile: due ? fileNameFor(due) : null, now: new Date(now).toISOString() });
}

// POST — the dashboard: { run: date } make and share it now (only the day
// that is due), { skip: date } no MOM that day (a holiday), { settings }.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status || 401 });
  let body: { run?: string; reshare?: string; skip?: string; unskip?: string; settings?: Partial<typeof DEFAULT_SETTINGS> };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const now = Date.now();
  const s = await getMomStore();
  const due = dueDate(now, s.settings);
  const nowIso = new Date(now).toISOString();

  if (body.run) {
    if (body.run !== due) {
      return NextResponse.json({ error: "Only the latest meeting day can be made here, before the next meeting starts. Older MOMs are never made automatically." }, { status: 409 });
    }
    const day = s.days[due] || emptyDay(due);
    if (day.status === "shared") return NextResponse.json({ error: "This MOM is already shared." }, { status: 409 });
    if (day.status === "working" && day.claimedAt && now - Date.parse(day.claimedAt) < CLAIM_MS) {
      return NextResponse.json({ error: "SyncHub is working on it now." }, { status: 409 });
    }
    if (day.status !== "built") day.status = "waiting";
    day.error = undefined;
    day.claimedAt = undefined;
    day.runRequested = nowIso;
    day.updatedAt = nowIso;
    s.days[due] = day;
  } else if (body.reshare) {
    // Marked shared, but the post isn't in the chat (e.g. Teams never really
    // sent it). Share the MOM already made again. SyncHub checks the chat
    // first, so a MOM that is there is never posted twice.
    if (body.reshare !== due) {
      return NextResponse.json({ error: "Only the latest meeting's MOM can be shared again here." }, { status: 409 });
    }
    const day = s.days[due];
    if (!day || day.status !== "shared" || !day.fileId || !day.orgUrl) {
      return NextResponse.json({ error: "There is no shared MOM to share again for this day." }, { status: 409 });
    }
    day.status = "built";
    day.byHand = false;
    day.error = undefined;
    day.claimedAt = undefined;
    day.runRequested = nowIso;
    day.updatedAt = nowIso;
    s.days[due] = day;
  } else if (body.skip) {
    const day = s.days[body.skip] || emptyDay(body.skip);
    if (day.status === "shared") return NextResponse.json({ error: "This MOM is already shared." }, { status: 409 });
    day.status = "skipped";
    day.updatedAt = nowIso;
    s.days[body.skip] = day;
  } else if (body.unskip) {
    const day = s.days[body.unskip];
    if (day && day.status === "skipped") {
      day.status = body.unskip === due ? "waiting" : "missed";
      day.updatedAt = nowIso;
    }
  } else if (body.settings) {
    const b = body.settings;
    const time = (v: unknown, d: string) => (typeof v === "string" && /^\d{2}:\d{2}$/.test(v) ? v : d);
    s.settings = {
      ...s.settings,
      enabled: typeof b.enabled === "boolean" ? b.enabled : s.settings.enabled,
      account: typeof b.account === "string" && /@/.test(b.account) ? b.account.trim().toLowerCase() : s.settings.account,
      meetingStart: time(b.meetingStart, s.settings.meetingStart),
      meetingEnd: time(b.meetingEnd, s.settings.meetingEnd),
    };
  } else {
    return NextResponse.json({ error: "Nothing to do" }, { status: 400 });
  }
  await saveMomStore(s);
  // "Make it now" / "Share again": SyncHub starts straight away.
  if (body.run || body.reshare) await wakeSyncHub("mom");
  return NextResponse.json({ ok: true });
}
