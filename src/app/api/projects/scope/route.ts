import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { scopeMap } from "@/lib/scope-map";
import type { Scope } from "@/lib/scope";

export const dynamic = "force-dynamic";

// Each project's scope for the Projects list (also a saved result, "scope").
let cache: { at: number; body: Record<string, Scope> } | null = null;

export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  if (!cache || Date.now() - cache.at > 60_000) cache = { at: Date.now(), body: await scopeMap() };
  return NextResponse.json({ projects: cache.body });
}
