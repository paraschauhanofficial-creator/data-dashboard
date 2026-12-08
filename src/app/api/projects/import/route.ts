import { NextResponse } from "next/server";
import { adminSupabase, saveStatus } from "@/lib/synchub-store";

export const dynamic = "force-dynamic";

type IncomingProject = {
  project_no: string;
  client?: string;
  project_name?: string;
};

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

  const clean = incoming
    .map((p) => ({
      project_no: String(p.project_no ?? "").trim().replace(/^#/, ""),
      client: (p.client ?? "").trim(),
      project_name: (p.project_name ?? "").trim(),
    }))
    .filter((p) => p.project_no.length > 0);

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
    .map((p) => ({
      ...p,
      data_status: "Pending Alignment",
      ivion_status: "Incoming",
      bundle_saved: false,
      archived: false,
    }));

  let inserted = 0;
  if (toInsert.length > 0) {
    const { error, count } = await adminSupabase
      .from("projects")
      .insert(toInsert, { count: "exact" });
    if (error) return NextResponse.json({ error: error.message, inserted: 0 }, { status: 500 });
    inserted = count ?? toInsert.length;
  }

  const result = {
    received: incoming.length,
    inserted,
    skipped_existing: clean.length - toInsert.length,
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
    });
  } catch {}

  return NextResponse.json(result);
}
