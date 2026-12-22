import { NextResponse } from "next/server";
import { publishAfter } from "@/lib/snapshots";
import { authorize } from "@/lib/synchub-store";
import { saveProjects, saveTeams, saveTijori, saveTrackers } from "@/lib/timetracking";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // the saved results are rebuilt after the reply (lib/snapshots.ts)

// SyncHub (extension only) sends what it read:
//   { kind: "tijori", rows, archiveRows, details }  Production Tracker (Active + Archive) + drawers
//   { kind: "projects", projects, merge? }          the Tijori Projects page (merge: only the newly added ones)
//   { kind: "teams", names, archived }              active and archived teams from Teams
//   { kind: "trackers", trackers, present?, scan? } summaries of Time Tracker Excel files
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "extension") {
    return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  }
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  // The pages' saved results are rebuilt once the read's calls are in.
  publishAfter("tijori");
  try {
    if (body?.kind === "tijori") {
      return NextResponse.json({
        ok: true,
        ...(await saveTijori(body.rows, body.details, body.archiveRows)),
      });
    }
    if (body?.kind === "teams") {
      return NextResponse.json({ ok: true, ...(await saveTeams(body.names, body.archived)) });
    }
    if (body?.kind === "projects") {
      return NextResponse.json({ ok: true, ...(await saveProjects(body.projects, body.merge === true)) });
    }
    if (body?.kind === "trackers") {
      return NextResponse.json({
        ok: true,
        ...(await saveTrackers(body.trackers, body.present, body.scan)),
      });
    }
    return NextResponse.json({ error: "Unknown kind" }, { status: 400 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Save failed" },
      { status: 500 }
    );
  }
}
