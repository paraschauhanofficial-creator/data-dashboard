import { NextResponse } from "next/server";
import { publishAfter } from "@/lib/snapshots";
import { buildIvionView } from "@/lib/ivion-view";
import { wakeSyncHub } from "@/lib/synchub-wake";
import { authorize } from "@/lib/synchub-store";
import { buildIvion, requestIvionRefresh, setIvionHandover, setIvionLink } from "@/lib/ivion";

export const dynamic = "force-dynamic";
// The saved results are rebuilt after the reply (lib/snapshots.ts): give it time.
export const maxDuration = 300;

// The IVION page: everything SyncHub has read, linked to Tijori projects.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  // ?view=1: the IVION page's view (the same as its saved result "ivion").
  if (new URL(req.url).searchParams.get("view")) return NextResponse.json(await buildIvionView());
  return NextResponse.json(await buildIvion());
}

// { action: "link", site, no }  link a site to a Tijori project (no: null clears it)
// { action: "handover", site, field: "cropped"|"cerqa"|"nas", on }  steps done outside IVION
// { action: "refresh" }         ask SyncHub for a full read now
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (b.action === "link" && typeof b.site === "string") {
    const no = typeof b.no === "string" && b.no.trim() ? b.no.trim().slice(0, 20) : null;
    await setIvionLink(b.site.slice(0, 200), no);
    publishAfter("ivion");
    return NextResponse.json({ ok: true });
  }
  if (b.action === "handover" && typeof b.site === "string" && (b.field === "cropped" || b.field === "cerqa" || b.field === "nas")) {
    await setIvionHandover(b.site.slice(0, 200), b.field, !!b.on);
    publishAfter("ivion");
    return NextResponse.json({ ok: true });
  }
  if (b.action === "refresh") {
    await requestIvionRefresh();
    await wakeSyncHub("ivion-refresh");
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
