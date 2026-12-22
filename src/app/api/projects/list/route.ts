import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { buildProjects } from "@/lib/projects-view";

export const dynamic = "force-dynamic";

// The Projects page (also its saved result "projects").
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  return NextResponse.json(await buildProjects());
}
