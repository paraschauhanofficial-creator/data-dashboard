import { NextResponse } from "next/server";
import { authorize, readJson, writeJson } from "@/lib/synchub-store";
import { wakeSyncHub } from "@/lib/synchub-wake";

export const dynamic = "force-dynamic";

// "Sync now" buttons on the SyncHub page: Tijori (full read), Teams (the
// Teams list), IVION (the planned read: projects awaiting data, new sites,
// sites processing) or the project drives (SyncHub opens the Data page on its
// computer, which reads T: and the archives there), or ACC (the projects and the
// backup's folders, Data → ACC backup). The request is kept for SyncHub's check-in, and SyncHub is
// woken straight away. Works from any device, SyncHub runs it on its computer.
const RUN_FILE = "synchub-run.json";
const KINDS = ["tijori", "teams", "ivion", "drives", "acc", "accUpload"] as const;
type Kind = (typeof KINDS)[number];

export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const b = await req.json().catch(() => null);
  const what = b?.what as Kind;
  if (!KINDS.includes(what)) return NextResponse.json({ error: "Unknown source" }, { status: 400 });
  const runs = await readJson<Partial<Record<Kind, string>>>(RUN_FILE, {});
  runs[what] = new Date().toISOString();
  await writeJson(RUN_FILE, runs);
  await wakeSyncHub(`run-${what}`);
  return NextResponse.json({ ok: true, at: runs[what] });
}

export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok) return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  return NextResponse.json(await readJson(RUN_FILE, {}));
}
