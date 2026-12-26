import { NextResponse } from "next/server";
import { authorize, adminSupabase, readJson, writeJson } from "@/lib/synchub-store";
import { wakeSyncHub } from "@/lib/synchub-wake";
import { answer, buildPlan, getNow, getRun, queueDone, reportTest, reportUpload, saveE57, saveProjectList, saveStructure, startTest, type Answer } from "@/lib/acc-backup";
import { announce } from "@/lib/snapshots";

export const dynamic = "force-dynamic";

// ACC backup: the plan (what goes where on ACC, what to ask), your answers,
// the E57 folder's file list (read in your browser), and from SyncHub what it
// read on ACC and how each upload went. Read-only towards the drives.
export async function GET(req: Request) {
  const auth = await authorize(req, false); // not counted as SyncHub calls (see authorize)
  if (!auth.ok) return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  if (new URL(req.url).searchParams.get("part") === "run") return NextResponse.json(await getRun());
  if (new URL(req.url).searchParams.get("part") === "now") return NextResponse.json({ now: await getNow() });
  return NextResponse.json(await buildPlan());
}

export async function POST(req: Request) {
  const auth = await authorize(req, false);
  if (!auth.ok) return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const b = (await req.json().catch(() => null)) as ({ action?: string } & Record<string, unknown>) | null;
  if (!b?.action) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    // From SyncHub: what it read on ACC, and each upload's progress.
    if (b.action === "projects" || b.action === "structure" || b.action === "upload" || b.action === "testReport" || b.action === "queueDone") {
      if (auth.via !== "extension") return NextResponse.json({ error: "Only SyncHub sends this" }, { status: 403 });
      // The list of ACC projects: SyncHub gets back which ones to open and read.
      if (b.action === "projects") return NextResponse.json({ ok: true, targets: await saveProjectList(b) });
      if (b.action === "structure") await saveStructure(b);
      else if (b.action === "queueDone") await queueDone(String(b.no || "").slice(0, 20));
      else if (b.action === "testReport") await reportTest(b as { state?: unknown; note?: unknown });
      else await reportUpload(b as { key?: unknown; state?: unknown; no?: unknown; target?: unknown; note?: unknown; items?: unknown });
    } else {
      if (auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      let by = "Someone";
      if (auth.userId) {
        const { data } = await adminSupabase.from("profiles").select("full_name, email").eq("id", auth.userId).single();
        by = (data?.full_name || data?.email || by).slice(0, 60);
      }
      // "e57" with a file list: the E57 folder was read; with one file: your answer.
      if (b.action === "e57" && Array.isArray(b.files)) {
        // Nothing new in the folder: open pages need not load the plan again.
        const changed = await saveE57(b);
        if (changed) await announce(["acc-backup"]).catch(() => {});
        return NextResponse.json({ ok: true, changed });
      } else if (b.action === "test") await startTest(b as { project?: unknown; path?: unknown; create?: unknown; file?: unknown }, by);
      else await answer(b as unknown as Answer, by);
      // "Stop now": SyncHub cuts off what is uploading.
      if (b.action === "run" && !b.on && b.now) {
        const runs = await readJson<Record<string, string>>("synchub-run.json", {});
        runs.accStop = new Date().toISOString();
        await writeJson("synchub-run.json", runs);
        await wakeSyncHub("acc-stop").catch(() => {});
      }
      // Start backup / a test upload: SyncHub starts uploading straight away.
      if (b.action === "test" || (b.action === "run" && b.on) || b.action === "readAcc") {
        const runs = await readJson<Record<string, string>>("synchub-run.json", {});
        runs[b.action === "readAcc" ? "acc" : "accUpload"] = new Date().toISOString();
        await writeJson("synchub-run.json", runs);
        await wakeSyncHub(b.action === "readAcc" ? "acc-read" : "acc-upload").catch(() => {});
      }
    }
    // Open pages reload the plan, except for "still uploading" notes (a page
    // shows those the next time it loads; the final result is announced).
    const note = (b.action === "upload" || b.action === "testReport") && (Array.isArray(b.items) ? (b.items as { state?: string; note?: string }[]).every((x) => x.state === "uploading" && !!x.note) : b.state === "uploading" && !!b.note);
    if (!note) await announce(["acc-backup"]).catch(() => {});
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not save" }, { status: 400 });
  }
}
