import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { buildTimeTracking } from "@/lib/timetracking";

export const dynamic = "force-dynamic";

// Signed-in dashboard users: the combined Tijori + time tracker view.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") {
    return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  }
  try {
    return NextResponse.json({ ...(await buildTimeTracking()), now: new Date().toISOString() });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not load time tracking" },
      { status: 500 }
    );
  }
}
