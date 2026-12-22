import { NextResponse } from "next/server";
import { authorize, adminSupabase } from "@/lib/synchub-store";
import { BOARD_STAGES, buildBoard, setOverride, type BoardStageKey } from "@/lib/board";
import { publishAfter } from "@/lib/snapshots";

export const dynamic = "force-dynamic";
// The saved results are rebuilt after the reply (lib/snapshots.ts): give it time.
export const maxDuration = 300;

// The Oversight board (also its saved result "board").
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  return NextResponse.json(await buildBoard());
}

// Set a stage by hand: { no, stage, state: "done" | "na" | null (back to automatic) }.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const b = await req.json().catch(() => null);
  const no = typeof b?.no === "string" ? b.no.trim().slice(0, 20) : "";
  const stage = b?.stage as BoardStageKey;
  const state = b?.state === "done" || b?.state === "na" ? b.state : null;
  if (!/^\d{3,4}([.-]\d{1,3})?$/.test(no) || !BOARD_STAGES.some((s) => s.key === stage)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  // Who set it: their name from their profile.
  let by = "Someone";
  if (auth.userId) {
    const { data } = await adminSupabase.from("profiles").select("full_name, email").eq("id", auth.userId).single();
    by = (data?.full_name || data?.email || by).slice(0, 60);
  }
  await setOverride(no, stage, state, by);
  publishAfter("board");
  return NextResponse.json({ ok: true });
}
