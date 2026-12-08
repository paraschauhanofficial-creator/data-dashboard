import { NextResponse } from "next/server";
import {
  authorize,
  getSources,
  getStatus,
  saveSources,
  type SyncSource,
} from "@/lib/synchub-store";

export const dynamic = "force-dynamic";

// GET: the SyncHub extension (secret) or a signed-in user reads the sources
// and the latest sync status.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  }

  try {
    const [sources, status] = await Promise.all([getSources(), getStatus()]);
    return NextResponse.json({ sources, status });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not load SyncHub settings", sources: [] },
      { status: 500 }
    );
  }
}

// PUT: a signed-in dashboard user saves the sources.
export async function PUT(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") {
    return NextResponse.json({ error: "Sign in to change SyncHub settings" }, { status: 401 });
  }

  let body: { sources?: SyncSource[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!Array.isArray(body.sources)) {
    return NextResponse.json({ error: "sources must be a list" }, { status: 400 });
  }

  try {
    const sources = await saveSources(body.sources);
    return NextResponse.json({ sources });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not save SyncHub settings" },
      { status: 500 }
    );
  }
}
