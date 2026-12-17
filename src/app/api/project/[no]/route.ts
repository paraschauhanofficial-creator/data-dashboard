import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { projectPage } from "@/lib/project-view";

export const dynamic = "force-dynamic";

// Everything about one project, for /project/<number>.
export async function GET(req: Request, ctx: { params: Promise<{ no: string }> }) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const { no } = await ctx.params;
  const page = await projectPage(decodeURIComponent(no).trim().slice(0, 40));
  if (!page) return NextResponse.json({ error: "No project with that number" }, { status: 404 });
  return NextResponse.json(page);
}
