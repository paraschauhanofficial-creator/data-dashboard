import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { saveRelease } from "@/lib/app-release";

export const dynamic = "force-dynamic";

// The GitHub build sends each new APK here (with the import secret), so the
// app can offer the update. Body: the APK; headers: its version.
const MAX = 4 * 1024 * 1024;

export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "extension") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const code = Number(req.headers.get("x-version-code"));
  const name = (req.headers.get("x-version-name") || "").trim();
  if (!Number.isInteger(code) || code < 1 || !/^\d+(\.\d+){1,3}$/.test(name)) return NextResponse.json({ error: "Bad version" }, { status: 400 });
  const apk = await req.arrayBuffer();
  // An APK is a zip: it starts with "PK".
  const head = new Uint8Array(apk.slice(0, 2));
  if (apk.byteLength < 1000 || apk.byteLength > MAX || head[0] !== 0x50 || head[1] !== 0x4b) return NextResponse.json({ error: "Not an APK" }, { status: 400 });
  const r = await saveRelease(apk, code, name);
  return NextResponse.json({ ok: true, ...r });
}
