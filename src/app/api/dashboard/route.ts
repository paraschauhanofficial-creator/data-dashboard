import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { buildDashboard } from "@/lib/dashboard";

export const dynamic = "force-dynamic";

// The Dashboard's summary (also kept as a saved result, see lib/snapshots.ts).
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  return NextResponse.json(await buildDashboard());
}
