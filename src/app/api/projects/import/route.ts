import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

// Service-role client: server-side only, bypasses RLS. Never exposed to the browser.
const adminSupabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

type IncomingProject = {
  project_no: string;
  client?: string;
  project_name?: string;
};

export async function POST(req: Request) {
  // Protect the endpoint with a shared secret so only our sync can call it.
  const secret = req.headers.get("x-import-secret");
  if (!process.env.TIJORI_IMPORT_SECRET || secret !== process.env.TIJORI_IMPORT_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { projects?: IncomingProject[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const incoming = Array.isArray(body.projects) ? body.projects : [];
  if (incoming.length === 0) {
    return NextResponse.json({ error: "No projects provided" }, { status: 400 });
  }

  // Normalise + drop anything without a project number.
  const clean = incoming
    .map((p) => ({
      project_no: String(p.project_no ?? "").trim().replace(/^#/, ""),
      client: (p.client ?? "").trim(),
      project_name: (p.project_name ?? "").trim(),
    }))
    .filter((p) => p.project_no.length > 0);

  // Which project numbers already exist? We only ADD new ones.
  const nos = clean.map((p) => p.project_no);
  const { data: existingRows, error: readErr } = await adminSupabase
    .from("projects")
    .select("project_no")
    .in("project_no", nos);

  if (readErr) {
    return NextResponse.json({ error: readErr.message }, { status: 500 });
  }

  const existing = new Set((existingRows ?? []).map((r) => r.project_no));

  // Deduplicate the incoming batch itself, then keep only genuinely new ones.
  const seen = new Set<string>();
  const toInsert = clean
    .filter((p) => {
      if (existing.has(p.project_no) || seen.has(p.project_no)) return false;
      seen.add(p.project_no);
      return true;
    })
    .map((p) => ({
      project_no: p.project_no,
      client: p.client,
      project_name: p.project_name,
      data_status: "Pending Alignment",
      ivion_status: "Incoming",
      bundle_saved: false,
      archived: false,
    }));

  let inserted = 0;
  if (toInsert.length > 0) {
    const { error: insErr, count } = await adminSupabase
      .from("projects")
      .insert(toInsert, { count: "exact" });
    if (insErr) {
      return NextResponse.json({ error: insErr.message, inserted: 0 }, { status: 500 });
    }
    inserted = count ?? toInsert.length;
  }

  return NextResponse.json({
    received: incoming.length,
    inserted,
    skipped_existing: clean.length - toInsert.length,
  });
}
