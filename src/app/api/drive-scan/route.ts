import { NextResponse } from "next/server";
import { publishAfter } from "@/lib/snapshots";
import { authorize } from "@/lib/synchub-store";
import { driveRootsSummary, removeDriveRoot, saveDriveScan } from "@/lib/data-overview";

export const dynamic = "force-dynamic";
// The saved results are rebuilt after the reply (lib/snapshots.ts): give it time.
export const maxDuration = 300;

// The drive folders read so far, on any computer (the SyncHub page lists them
// in browsers that cannot read them, e.g. at home).
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok) return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  return NextResponse.json({ drives: await driveRootsSummary() });
}

// A browser that has the project drives sends what it read: folder and file
// names, sizes and dates under each active project's PC Data (never contents).
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const body = await req.json().catch(() => null);
  try {
    const r = await saveDriveScan(body, auth.userId || "");
    if (r.changed) publishAfter("drives");
    return NextResponse.json({ ok: true, projects: r.n, changed: r.changed });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not save" }, { status: 400 });
  }
}

// A drive folder removed on the SyncHub page: its names are dropped too.
export async function DELETE(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const b = await req.json().catch(() => null);
  if (typeof b?.id === "string") await removeDriveRoot(b.id.slice(0, 40));
  publishAfter("drives");
  return NextResponse.json({ ok: true });
}
