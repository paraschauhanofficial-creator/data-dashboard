import { NextResponse } from "next/server";
import { authorize, savePresence, type SourceState } from "@/lib/synchub-store";

export const dynamic = "force-dynamic";

const STATES: SourceState[] = ["in", "out", "unknown", "off"];

// The SyncHub extension checks in here about once a minute: it is alive,
// whether a sync is running, and the sign-in state of each source.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "extension") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { syncing?: boolean; version?: string; sources?: Record<string, string> };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const sources: Record<string, SourceState> = {};
  for (const [kind, state] of Object.entries(body.sources ?? {}).slice(0, 20)) {
    if (/^[a-z0-9_-]{1,32}$/.test(kind) && STATES.includes(state as SourceState)) {
      sources[kind] = state as SourceState;
    }
  }

  try {
    await savePresence({
      lastSeen: new Date().toISOString(),
      syncing: body.syncing === true,
      version: String(body.version ?? "").slice(0, 20),
      sources,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not record check-in" },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
