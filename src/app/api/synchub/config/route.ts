import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

// Read-only config feed for the SyncHub extension.
// Returns the enabled source URLs configured in the dashboard's SyncHub page.
const adminSupabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

export async function GET(req: Request) {
  const secret = req.headers.get("x-import-secret");
  if (
    !process.env.TIJORI_IMPORT_SECRET ||
    secret !== process.env.TIJORI_IMPORT_SECRET
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data, error } = await adminSupabase
    .from("synchub_sources")
    .select("kind,name,url,enabled")
    .eq("enabled", true);

  if (error) {
    return NextResponse.json(
      { error: error.message, sources: [] },
      { status: 500 }
    );
  }

  return NextResponse.json({ sources: data || [] });
}
