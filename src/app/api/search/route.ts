import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { search } from "@/lib/project-view";

export const dynamic = "force-dynamic";

// Top-bar search: projects, IVION sites, teams and MOMs.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const q = new URL(req.url).searchParams.get("q") || "";
  return NextResponse.json({ hits: await search(q) });
}
