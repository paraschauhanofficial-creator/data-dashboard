import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { notify } from "@/lib/notifications";
import { dueDate, emptyDay, getMomStore, saveMomStore, type MomNote, type MomTask } from "@/lib/mom-store";

export const dynamic = "force-dynamic";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);
const url = (v: unknown) => {
  const s = str(v, 600);
  return s && /^https:\/\/[a-z0-9-]+(-my)?\.sharepoint\.com\//i.test(s) ? s : undefined;
};
const pretty = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

// SyncHub reports on the MOM it is making.
//  kind: "step"     still working (step)
//        "waiting"  no recap yet: try again later (releases the run);
//                   with attention: true it needs a person (sign in to Teams)
//        "account"  this Chrome profile is not the MOM account (releases it)
//        "manual"   the MOM file already exists but SyncHub did not make it
//        "built"    file in OneDrive with its links, not posted yet
//        "shared"   posted in the chat
//        "failed"   stopped (error)
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "extension") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const date = str(b.date, 10) || "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "Bad date" }, { status: 400 });
  const s = await getMomStore();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const day = s.days[date] || emptyDay(date);
  // A report for a day that is no longer due changes nothing but a late
  // "shared" (the post went out, the record must say so).
  if (date !== dueDate(now, s.settings) && b.kind !== "shared") return NextResponse.json({ ok: false, error: "Not due" });

  const kind = String(b.kind || "");
  day.updatedAt = nowIso;
  if (kind === "step") {
    day.step = str(b.step, 160);
  } else if (kind === "waiting" || kind === "account") {
    if (day.status === "working") day.status = "waiting";
    day.step = str(b.reason, 200);
    day.claimedAt = undefined;
  } else {
    for (const k of ["momNo", "fileName", "fileId", "previous", "recapLabel"] as const) {
      const v = str(b[k], 200);
      if (v) day[k] = v;
    }
    for (const k of ["webUrl", "anyoneUrl", "orgUrl"] as const) {
      const v = url(b[k]);
      if (v) day[k] = v;
    }
    if (Array.isArray(b.tasks)) day.tasks = (b.tasks as MomTask[]).slice(0, 60).map((t) => ({ title: String(t.title || "").slice(0, 120), text: String(t.text || "").slice(0, 800) }));
    if (Array.isArray(b.notes)) day.notes = (b.notes as MomNote[]).slice(0, 120).map((n) => ({ level: n.level ? 1 : 0, title: String(n.title || "").slice(0, 160), text: String(n.text || "").slice(0, 1600) }));
    if (Array.isArray(b.prevTasks)) day.prevTasks = (b.prevTasks as { text: string; done: boolean | null }[]).slice(0, 60).map((t) => ({ text: String(t.text || "").slice(0, 400), done: typeof t.done === "boolean" ? t.done : null }));
    day.step = undefined;
    day.claimedAt = undefined;
    if (kind === "built") {
      day.status = "built";
      day.error = undefined;
    } else if (kind === "shared") {
      day.status = "shared";
      day.error = undefined;
      if (b.byHand === true) {
        day.byHand = true;
        day.sharedAt = undefined;
      } else day.sharedAt = nowIso;
    } else if (kind === "manual") {
      day.status = "manual";
    } else if (kind === "failed") {
      // A file already in OneDrive stays: the next try only posts it.
      day.status = day.fileId && day.anyoneUrl ? "built" : "failed";
      day.error = str(b.error, 400) || "Stopped";
    } else {
      return NextResponse.json({ error: "Unknown report" }, { status: 400 });
    }
  }
  s.days[date] = day;
  await saveMomStore(s);

  const file = (day.fileName || "MOM").replace(/\.docx$/, "");
  // Waiting on something only a person can do (sign in to Teams): say it once.
  if (kind === "waiting" && b.attention === true) {
    await notify([
      {
        kind: "mom",
        level: "warning",
        title: `MOM for ${pretty(date)} is waiting for you`,
        body: day.step,
        href: "/mom",
        key: `mom-attention-${date}-${(day.step || "").slice(0, 40)}`,
      },
    ]);
  }
  if (kind === "shared" && b.byHand === true) {
    await notify([
      {
        kind: "mom",
        level: "info",
        title: `${file} is shared in ${s.settings.postChat.title}`,
        body: day.momNo
          ? `SyncHub made it for the ${pretty(date)} meeting, but it was posted by hand before SyncHub could; it was not posted twice.`
          : `It was made and posted by hand for the ${pretty(date)} meeting; SyncHub found it and recorded it.`,
        href: "/mom",
        key: `mom-shared-${date}`,
      },
    ]);
  } else if (kind === "shared") {
    await notify([
      {
        kind: "mom",
        level: "success",
        title: `${file} shared in ${s.settings.postChat.title}`,
        body: `${day.momNo || "MOM"} for the ${pretty(date)} meeting: ${day.tasks?.length ?? 0} follow-up tasks for ${pretty(day.followUpFor || date)}.`,
        href: "/mom",
        key: `mom-shared-${date}`,
      },
    ]);
  } else if (kind === "failed") {
    await notify([
      {
        kind: "mom",
        level: "error",
        title: `MOM for ${pretty(date)} was not shared`,
        body: day.error,
        href: "/mom",
        key: `mom-failed-${date}-${(day.error || "").slice(0, 40)}`,
      },
    ]);
  } else if (kind === "manual") {
    await notify([
      {
        kind: "mom",
        level: "info",
        title: `${file} was already made by hand`,
        body: "SyncHub left it as it is and did not post anything.",
        href: "/mom",
        key: `mom-manual-${date}`,
      },
    ]);
  }
  return NextResponse.json({ ok: true });
}
