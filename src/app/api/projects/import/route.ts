import { NextResponse } from "next/server";
import { publishAfter } from "@/lib/snapshots";
import { adminSupabase, getSettings, saveStatus } from "@/lib/synchub-store";

export const dynamic = "force-dynamic";
// The saved results are rebuilt after the reply (lib/snapshots.ts): give it time.
export const maxDuration = 300;

type IncomingProject = {
  project_no: string;
  client?: string;
  project_name?: string;
  tijori_status?: string;
};

// Tijori statuses that mean the job is already done.
const FINISHED = new Set(["delivered", "completed", "cancelled", "archived"]);

// Add-only import used by the SyncHub extension.
// New project numbers are inserted; existing ones are never touched.
export async function POST(req: Request) {
  const secret = req.headers.get("x-import-secret");
  if (!process.env.TIJORI_IMPORT_SECRET || secret !== process.env.TIJORI_IMPORT_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { projects?: IncomingProject[]; source?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const incoming = Array.isArray(body.projects) ? body.projects : [];
  if (incoming.length === 0) {
    return NextResponse.json({ error: "No projects provided" }, { status: 400 });
  }

  // Finished projects: skip them, or add them straight to the Archive,
  // as chosen on the dashboard's SyncHub page.
  let finishedMode: "skip" | "archive" = "skip";
  try {
    finishedMode = (await getSettings()).finishedProjects;
  } catch {}

  let skippedFinished = 0;
  const clean = incoming
    .map((p) => ({
      project_no: String(p.project_no ?? "").trim().replace(/^#/, ""),
      client: (p.client ?? "").trim(),
      project_name: (p.project_name ?? "").trim(),
      finished: FINISHED.has(String(p.tijori_status ?? "").trim().toLowerCase()),
    }))
    .filter((p) => p.project_no.length > 0)
    .filter((p) => {
      if (p.finished && finishedMode === "skip") {
        skippedFinished++;
        return false;
      }
      return true;
    });

  // Look up existing numbers in chunks (keeps the request URL short).
  const existing = new Set<string>();
  const nos = [...new Set(clean.map((p) => p.project_no))];
  for (let i = 0; i < nos.length; i += 200) {
    const { data, error } = await adminSupabase
      .from("projects")
      .select("project_no")
      .in("project_no", nos.slice(i, i + 200));
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    (data ?? []).forEach((r) => existing.add(r.project_no));
  }

  const seen = new Set<string>();
  const toInsert = clean
    .filter((p) => {
      if (existing.has(p.project_no) || seen.has(p.project_no)) return false;
      seen.add(p.project_no);
      return true;
    })
    .map(({ finished, ...p }) => ({
      ...p,
      data_status: "Pending Alignment",
      ivion_status: "Incoming",
      bundle_saved: false,
      // Already delivered in Tijori: file it in the Archive (restorable),
      // so it doesn't show up as an open task.
      archived: finished,
    }));

  let inserted = 0;
  if (toInsert.length > 0) {
    const { error, count } = await adminSupabase
      .from("projects")
      .insert(toInsert, { count: "exact" });
    if (error) return NextResponse.json({ error: error.message, inserted: 0 }, { status: 500 });
    inserted = count ?? toInsert.length;
  }

  // "Add to Archive" also tidies up finished projects that an earlier sync
  // added as active. Only rows still exactly at the import defaults are moved,
  // so anything your team has already worked on is left alone.
  let archivedExisting = 0;
  if (finishedMode === "archive") {
    const finishedExisting = clean
      .filter((p) => p.finished && existing.has(p.project_no))
      .map((p) => p.project_no);
    for (let i = 0; i < finishedExisting.length; i += 200) {
      const { data, error } = await adminSupabase
        .from("projects")
        .update({ archived: true })
        .in("project_no", finishedExisting.slice(i, i + 200))
        .eq("archived", false)
        .eq("data_status", "Pending Alignment")
        .eq("ivion_status", "Incoming")
        .eq("bundle_saved", false)
        .select("project_no");
      if (error) break;
      archivedExisting += data?.length ?? 0;
    }
  }

  const result = {
    received: incoming.length,
    inserted,
    skipped_existing: clean.length - toInsert.length,
    skipped_finished: skippedFinished,
    archived_existing: archivedExisting,
  };

  // Record the latest sync so the dashboard's SyncHub page can show it.
  // A failure here must not fail the import itself.
  try {
    await saveStatus({
      lastSyncAt: new Date().toISOString(),
      source: body.source || "tijori",
      received: result.received,
      inserted: result.inserted,
      skipped: result.skipped_existing,
      skippedFinished: result.skipped_finished,
      archivedExisting: result.archived_existing,
    });
  } catch {}

  publishAfter("tijori");
  return NextResponse.json(result);
}
