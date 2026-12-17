import type { ProjectView, TijoriDetail } from "@/lib/timetracking";

// A project's scope: Arch and MEP EMD and Tier from Tijori, Area SF and
// man-hours from its Time Tracker (Tijori's approximate area when the tracker
// has none). Used by the Projects list and the project view.
export type Scope = {
  archEmd?: string; // "Interior / Exterior" or one of them
  mepEmd?: string;
  tier?: string;
  areaSf?: number | null;
  areaText?: string; // Tijori's approximate area, when no tracker number
  hours?: number;
};

const real = (v?: string | null) => (v && v.trim() && v.trim() !== "—" && v.trim() !== "-" ? v.trim() : undefined);

export function scopeOf(p: ProjectView, d?: TijoriDetail): Scope {
  const ai = real(d?.archEmdInterior);
  const ae = real(d?.archEmdExterior);
  return {
    archEmd: ai && ae ? (ai === ae ? ai : `${ai} / ${ae}`) : ai || ae,
    mepEmd: real(d?.mepEmd),
    tier: real(p.tracker?.tier || undefined) || real(d?.mepTier),
    areaSf: p.tracker?.areaSf ?? null,
    areaText: p.tracker?.areaSf ? undefined : real(p.tijoriArea),
    hours: p.totalHours > 0 ? Math.round(p.totalHours * 10) / 10 : undefined,
  };
}

export const hasScope = (s: Scope) => !!(s.archEmd || s.mepEmd || s.tier || s.areaSf || s.areaText || s.hours);
