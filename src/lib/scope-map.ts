import { buildTimeTracking, getTijoriStore } from "@/lib/timetracking";
import { hasScope, scopeOf, type Scope } from "@/lib/scope";

// Each project's scope for the Projects list (see lib/scope.ts).
export async function scopeMap(): Promise<Record<string, Scope>> {
  const [tt, tj] = await Promise.all([buildTimeTracking(), getTijoriStore()]);
  const out: Record<string, Scope> = {};
  for (const p of tt.projects) {
    const s = scopeOf(p, tj.details[p.no]);
    if (hasScope(s)) out[p.no] = s;
  }
  return out;
}
