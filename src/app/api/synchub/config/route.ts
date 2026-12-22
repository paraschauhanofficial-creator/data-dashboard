import { NextResponse } from "next/server";
import { wakeListenInfo } from "@/lib/synchub-wake";
import {
  authorize,
  getPresence,
  getSettings,
  getSources,
  getStatus,
  saveSettings,
  saveSources,
  type SyncSettings,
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
    const [sources, status, presence, settings] = await Promise.all([
      getSources(),
      getStatus(),
      getPresence(),
      getSettings(),
    ]);
    return NextResponse.json({
      sources,
      status,
      presence,
      settings,
      now: new Date().toISOString(),
      // Only admins (signed in, with two-factor) can see the secret, to paste it into
      // SyncHub's settings. The extension itself never receives it from here.
      ...(auth.via === "user" && auth.admin
        ? { importSecret: process.env.TIJORI_IMPORT_SECRET ?? "" }
        : auth.via === "user"
          ? { secretAdminsOnly: true }
          : { realtime: wakeListenInfo() }),
    });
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

  let body: { sources?: SyncSource[]; settings?: Partial<SyncSettings> };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (body.sources !== undefined && !Array.isArray(body.sources)) {
    return NextResponse.json({ error: "sources must be a list" }, { status: 400 });
  }

  try {
    const sources = body.sources ? await saveSources(body.sources) : await getSources();
    const settings = body.settings ? await saveSettings(body.settings) : await getSettings();
    return NextResponse.json({ sources, settings });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not save SyncHub settings" },
      { status: 500 }
    );
  }
}
