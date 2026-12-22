import { NextResponse } from "next/server";
import { publishAfter } from "@/lib/snapshots";
import { authorize } from "@/lib/synchub-store";
import { getIvionStoreRecent, ivionReadPlan, saveIvionScan, saveIvionSite, saveIvionSiteBatch, saveIvionSites, saveIvionUsage } from "@/lib/ivion";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // the saved results are rebuilt after the reply (lib/snapshots.ts)

// SyncHub (extension only) sends what it read from IVION:
//   { kind: "sites", sites }       the All sites list
//   { kind: "site", ...detail }    one site: tasks, processed data, bundles
//   { kind: "site-batch", sites }  several sites in one save
//   { kind: "scan", startedAt, finishedAt?, done, total, kind2 }
// GET tells SyncHub whether someone pressed "Refresh now" on the dashboard.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "extension") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  try {
    if (body.kind === "sites") return NextResponse.json({ ok: true, ...(await saveIvionSites(body.sites)) });
    if (body.kind === "site") return NextResponse.json(await saveIvionSite(body));
    if (body.kind === "site-batch") return NextResponse.json(await saveIvionSiteBatch(body.sites));
    if (body.kind === "usage") {
      publishAfter("ivion");
      return NextResponse.json(await saveIvionUsage(body));
    }
    if (body.kind === "scan") {
      // Sites come in batches during a read; the saved results are rebuilt
      // when it ends (or when SyncHub says it is done, /api/synchub/done).
      if (body.finishedAt) publishAfter("ivion");
      return NextResponse.json(await saveIvionScan({ ...body, kind: body.scanKind }));
    }
    return NextResponse.json({ error: "Unknown kind" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Save failed" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "extension") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  // ?plan=1: the sites to read at SyncHub's 06:00 / 20:00 run.
  if (new URL(req.url).searchParams.get("plan")) return NextResponse.json(await ivionReadPlan());
  const s = await getIvionStoreRecent(30_000);
  return NextResponse.json({ refreshAt: s.refreshAt || null, lastFull: s.scan?.kind === "full" ? s.scan.finishedAt || null : null });
}
