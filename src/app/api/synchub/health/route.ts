import { NextResponse } from "next/server";
import { getPause } from "@/lib/synchub-pause";
import { getSignIns } from "@/lib/signins";
import { supabaseUsage } from "@/lib/supabase-usage";
import { authorize, getPresence, readJson } from "@/lib/synchub-store";
import { ALL_SNAPSHOTS, getIndex, lastErrors, rebuild } from "@/lib/snapshots";
import { getUsage, istDay, SYNC_DAILY_LIMIT, CPU_DAILY_WARN_MS, flushUsage } from "@/lib/usage-meter";

export const dynamic = "force-dynamic";
// The saved results are rebuilt after the reply (lib/snapshots.ts): give it time.
export const maxDuration = 300;

// The SyncHub page's health panel: the saved results and when each was
// updated, the budget meter (today and this month), SyncHub's wake channel
// and its jobs' last results. Opened rarely: read on demand only.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  // Only the sign-ins: refreshed when SyncHub checks in, while the page is open.
  if (new URL(req.url).searchParams.get("part") === "signins") return NextResponse.json({ signins: await getSignIns() });
  await flushUsage();
  const [index, usage, presence, jobs, paused, supabase, signins] = await Promise.all([
    getIndex(),
    getUsage(),
    getPresence(),
    readJson<Record<string, unknown>>("synchub-jobs.json", {}),
    getPause(),
    supabaseUsage(),
    getSignIns().catch(() => null),
  ]);
  const today = istDay();
  const month = today.slice(0, 7);
  const monthDays = Object.entries(usage.days || {}).filter(([d]) => d.startsWith(month));
  const sum = (k: "userCalls" | "syncCalls" | "cpuMs" | "readKB" | "snapKB") => Math.round(monthDays.reduce((a, [, d]) => a + (d[k] || 0), 0));
  return NextResponse.json({
    index,
    today: usage.days?.[today] || null,
    // Days measured so far: whole days plus the part of today gone by (India
    // time), so an estimate made early in the morning is not inflated.
    month: { days: Math.max(0.25, monthDays.filter(([d]) => d !== today).length + ((Date.now() + 5.5 * 3600_000) % 86_400_000) / 86_400_000), userCalls: sum("userCalls"), syncCalls: sum("syncCalls"), cpuMs: sum("cpuMs"), readKB: sum("readKB"), snapKB: sum("snapKB") },
    history: monthDays.sort(([a], [b]) => a.localeCompare(b)).map(([day, d]) => ({ day, cpuMs: Math.round(d.cpuMs), calls: d.userCalls + d.syncCalls })),
    limits: { syncDaily: SYNC_DAILY_LIMIT, cpuDailyWarnMs: CPU_DAILY_WARN_MS, cpuMonthMs: 4 * 3600_000, egressMonthKB: 5 * 1024 * 1024 },
    presence,
    jobs,
    paused,
    supabase,
    signins,
  });
}

// Admin: rebuild every saved result now (first setup, or after a fix).
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user" || !auth.admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  for (const k of Object.keys(lastErrors)) delete lastErrors[k];
  const index = await rebuild(ALL_SNAPSHOTS);
  return NextResponse.json({ ok: true, index, errors: { ...lastErrors } });
}
