import { NextResponse } from "next/server";
import { publishAfter } from "@/lib/snapshots";
import { authorize } from "@/lib/synchub-store";
import { saveCheck } from "@/lib/data-overview";

export const dynamic = "force-dynamic";
// The saved results are rebuilt after the reply (lib/snapshots.ts): give it time.
export const maxDuration = 300;

// Your Revit check: { no, site?, aligned?: boolean, revit?: "2022".."2027" | "" }.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const body = await req.json().catch(() => null);
  try {
    await saveCheck(body, auth.userId || "");
    publishAfter("drives");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not save" }, { status: 400 });
  }
}
