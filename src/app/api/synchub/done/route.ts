import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { publishAfter, type Change } from "@/lib/snapshots";

export const dynamic = "force-dynamic";
// The saved results are rebuilt after the reply (lib/snapshots.ts): give it time.
export const maxDuration = 300;

// SyncHub says a read has finished: the pages' saved results it touched are
// rebuilt once (not after every batch it sent).
const WHAT: Record<string, Change> = { tijori: "tijori", trackers: "tijori", teams: "tijori", ivion: "ivion", drives: "drives" };

export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "extension") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = await req.json().catch(() => null);
  const change = WHAT[String(b?.what || "")];
  if (!change) return NextResponse.json({ error: "Unknown" }, { status: 400 });
  publishAfter(change);
  return NextResponse.json({ ok: true });
}
