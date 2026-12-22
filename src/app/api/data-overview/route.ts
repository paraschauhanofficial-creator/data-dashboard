import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { dataOverview } from "@/lib/data-overview";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// The Data page's overview: active projects, IVION data, the project drives, Revit checks.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  try {
    return NextResponse.json(await dataOverview());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not load" }, { status: 500 });
  }
}
