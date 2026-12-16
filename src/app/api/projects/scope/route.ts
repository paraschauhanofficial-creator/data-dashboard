import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { buildTimeTracking, getTijoriStore } from "@/lib/timetracking";

export const dynamic = "force-dynamic";

// Each project's scope for the Projects list: Arch and MEP EMD and Tier from
// Tijori, Area SF and man-hours from its Time Tracker (Tijori's approximate
// area when the tracker has none).
export type Scope = {
  archEmd?: string; // "Interior / Exterior" or one of them
  mepEmd?: string;
  tier?: string;
  areaSf?: number | null;
  areaText?: string; // Tijori's approximate area, when no tracker number
  hours?: number;
};

const real = (v?: string | null) => (v && v.trim() && v.trim() !== "—" && v.trim() !== "-" ? v.trim() : undefined);

let cache: { at: number; body: Record<string, Scope> } | null = null;

export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  if (cache && Date.now() - cache.at < 60_000) return NextResponse.json({ projects: cache.body });

  const [tt, tj] = await Promise.all([buildTimeTracking(), getTijoriStore()]);
  const out: Record<string, Scope> = {};
  for (const p of tt.projects) {
    const d = tj.details[p.no];
    const ai = real(d?.archEmdInterior);
    const ae = real(d?.archEmdExterior);
    const archEmd = ai && ae ? (ai === ae ? ai : `${ai} / ${ae}`) : ai || ae;
    const s: Scope = {
      archEmd,
      mepEmd: real(d?.mepEmd),
      tier: real(p.tracker?.tier || undefined) || real(d?.mepTier),
      areaSf: p.tracker?.areaSf ?? null,
      areaText: p.tracker?.areaSf ? undefined : real(p.tijoriArea),
      hours: p.totalHours > 0 ? Math.round(p.totalHours * 10) / 10 : undefined,
    };
    if (s.archEmd || s.mepEmd || s.tier || s.areaSf || s.areaText || s.hours) out[p.no] = s;
  }
  cache = { at: Date.now(), body: out };
  return NextResponse.json({ projects: out });
}
