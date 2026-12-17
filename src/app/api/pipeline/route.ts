import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { buildPipeline } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

// The Pipeline page: every active project's stage, days in it, and delivery risk.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  try {
    return NextResponse.json(await buildPipeline());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not build the pipeline" }, { status: 500 });
  }
}
