import { NextResponse } from "next/server";
import { authorize, adminSupabase } from "@/lib/synchub-store";
import { applyTrack, getTracker, type TrackAction } from "@/lib/ivion-tracker";
import { announce } from "@/lib/snapshots";

export const dynamic = "force-dynamic";

// IVION site tracker: what was set by hand (stages, bundle names, notes) and
// when SyncHub first saw each bundle. Small; read when the IVION page opens.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  return NextResponse.json(await getTracker());
}

// { action: "stage", site, stage | null (back to automatic), fp }
// { action: "bundle", site, which: "last" | "current", name | null }
// { action: "note", site, text } · { action: "unnote", site, id }
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const b = (await req.json().catch(() => null)) as TrackAction | null;
  if (!b || typeof b !== "object") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  let by = "Someone";
  if (auth.userId) {
    const { data } = await adminSupabase.from("profiles").select("full_name, email").eq("id", auth.userId).single();
    by = (data?.full_name || data?.email || by).slice(0, 60);
  }
  const r = await applyTrack(b, by);
  if ("error" in r) return NextResponse.json(r, { status: 400 });
  // Other open IVION pages pick it up (no polling).
  await announce(["ivion-tracker"]).catch(() => {});
  return NextResponse.json({ ok: true, entry: r });
}
