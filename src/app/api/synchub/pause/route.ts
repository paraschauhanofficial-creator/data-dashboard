import { NextResponse } from "next/server";
import { adminSupabase, authorize } from "@/lib/synchub-store";
import { setPause } from "@/lib/synchub-pause";
import { wakeSyncHub } from "@/lib/synchub-wake";

export const dynamic = "force-dynamic";

// Pause or resume every SyncHub: { paused: true | false }.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const b = await req.json().catch(() => null);
  if (typeof b?.paused !== "boolean") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  let by = "Someone";
  if (auth.userId) {
    const { data } = await adminSupabase.from("profiles").select("full_name, email").eq("id", auth.userId).single();
    by = (data?.full_name || data?.email || by).slice(0, 60);
  }
  const paused = await setPause(b.paused, by);
  // Tell every SyncHub now (it checks in and hears the new state).
  await wakeSyncHub(b.paused ? "pause" : "resume").catch(() => {});
  return NextResponse.json({ ok: true, paused });
}
