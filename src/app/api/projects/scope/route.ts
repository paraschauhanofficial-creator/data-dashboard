import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { buildTimeTracking, getTijoriStore } from "@/lib/timetracking";
import { hasScope, scopeOf, type Scope } from "@/lib/scope";

export const dynamic = "force-dynamic";

// Each project's scope for the Projects list (see lib/scope.ts).
let cache: { at: number; body: Record<string, Scope> } | null = null;

export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  if (cache && Date.now() - cache.at < 60_000) return NextResponse.json({ projects: cache.body });

  const [tt, tj] = await Promise.all([buildTimeTracking(), getTijoriStore()]);
  const out: Record<string, Scope> = {};
  for (const p of tt.projects) {
    const s = scopeOf(p, tj.details[p.no]);
    if (hasScope(s)) out[p.no] = s;
  }
  cache = { at: Date.now(), body: out };
  return NextResponse.json({ projects: out });
}
