import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { registerToken, removeToken } from "@/lib/push";

export const dynamic = "force-dynamic";

// The Android app registers its phone for push notifications (signed-in,
// approved, active users with two-factor only), and removes it on sign-out.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user" || !auth.userId) return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const b = await req.json().catch(() => null);
  try {
    await registerToken(auth.userId, !!auth.admin, b?.token, b?.device);
  } catch {
    return NextResponse.json({ error: "Invalid token" }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user" || !auth.userId) return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const b = await req.json().catch(() => null);
  await removeToken(auth.userId, b?.token);
  return NextResponse.json({ ok: true });
}
