import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { getRelease, releaseLink } from "@/lib/app-release";

export const dynamic = "force-dynamic";

// The newest app version; with ?link=1 also a 10-minute download link.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const r = await getRelease();
  if (!r) return NextResponse.json({ release: null });
  const link = new URL(req.url).searchParams.get("link") === "1" ? await releaseLink(r) : undefined;
  return NextResponse.json({ release: r, link });
}
