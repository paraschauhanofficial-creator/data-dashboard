import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { SYNCHUB_FILES, SYNCHUB_VERSION } from "@/lib/synchub-package";

export const dynamic = "force-dynamic";

// The latest SyncHub, file by file, for "Update SyncHub" on the SyncHub page.
// Signed-in users only.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status || 401 });
  const full = new URL(req.url).searchParams.get("files") === "1";
  return NextResponse.json(full ? { version: SYNCHUB_VERSION, files: SYNCHUB_FILES } : { version: SYNCHUB_VERSION });
}
