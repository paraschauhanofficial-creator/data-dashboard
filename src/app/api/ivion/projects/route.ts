import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { ivionByProject } from "@/lib/ivion";

export const dynamic = "force-dynamic";

// Each Tijori project's IVION sites: live or not, and what is waiting.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  return NextResponse.json({ projects: await ivionByProject() });
}
