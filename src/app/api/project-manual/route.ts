import { NextResponse } from "next/server";
import { authorize, adminSupabase } from "@/lib/synchub-store";
import { applyManual, getManual, type ManualAction } from "@/lib/project-manual";
import { announce, publishAfter } from "@/lib/snapshots";

export const dynamic = "force-dynamic";
// The saved results are rebuilt after the reply (lib/snapshots.ts): give it time.
export const maxDuration = 300;

// Values set by hand for projects, and project notes (Projects and Data pages).
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  return NextResponse.json(await getManual());
}

// { action: "set", no, field: "team" | "ivion" | "drive" | "folder", value | null (back to automatic) }
// { action: "note", no, text } · { action: "unnote", no, id }
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const b = (await req.json().catch(() => null)) as ManualAction | null;
  if (!b || typeof b !== "object") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  let by = "Someone";
  if (auth.userId) {
    const { data } = await adminSupabase.from("profiles").select("full_name, email").eq("id", auth.userId).single();
    by = (data?.full_name || data?.email || by).slice(0, 60);
  }
  const r = await applyManual(b, by);
  if ("error" in r) return NextResponse.json(r, { status: 400 });
  await announce(["project-manual"]).catch(() => {});
  // A value feeds the Data overview, the Projects list and the Board.
  if (r.rebuild) publishAfter("drives");
  return NextResponse.json({ ok: true, entry: r.entry });
}
