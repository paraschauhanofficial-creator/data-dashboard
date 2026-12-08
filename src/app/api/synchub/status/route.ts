import { NextResponse } from "next/server";
import { authorize, getPresence, getStatus } from "@/lib/synchub-store";

export const dynamic = "force-dynamic";

// Lightweight status for the navbar: extension presence + last sync.
// `now` is the server's clock, so "connected" isn't thrown off by a wrong PC clock.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  }

  try {
    const [presence, status] = await Promise.all([getPresence(), getStatus()]);
    return NextResponse.json({ presence, status, now: new Date().toISOString() });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not load status" },
      { status: 500 }
    );
  }
}
