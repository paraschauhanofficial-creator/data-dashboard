import { after } from "next/server";
import { readJson, writeJson, takeReadBytes } from "@/lib/synchub-store";

// The budget meter: how much the dashboard uses Vercel (calls and CPU) and
// Supabase (bytes read) per day, so the SyncHub page can show it and SyncHub
// can slow down before Vercel's monthly limit is near.
//
// Counted in memory by each server instance and written out at most every
// 10 minutes (and after building saved results), so the meter itself costs
// almost nothing. CPU is the instance's own process CPU between write-outs,
// which is what Vercel bills as Active CPU (waiting on the network is not).

export type DayUsage = {
  userCalls: number; // dashboard pages and the app
  syncCalls: number; // SyncHub
  accCalls?: number; // SyncHub's ACC backup reports (not in the SyncHub limit)
  cpuMs: number;
  readKB: number; // read from Supabase by the server
  snapKB: number; // saved results written (pages download these when changed)
  publishes: number;
  files?: Record<string, number>; // KB read per store file (what uses the egress)
};
export type Usage = { days: Record<string, DayUsage> };

const FILE = "usage.json";
const FLUSH_MS = 10 * 60 * 1000;
// Above this many SyncHub calls in a day, SyncHub goes to slow mode.
export const SYNC_DAILY_LIMIT = 200;
// Above this much server CPU in a day (≈ 4 h a month spread over 30 days is
// 8 min a day), the SyncHub page warns.
export const CPU_DAILY_WARN_MS = 3 * 60 * 1000;

const empty = (): DayUsage => ({ userCalls: 0, syncCalls: 0, accCalls: 0, cpuMs: 0, readKB: 0, snapKB: 0, publishes: 0 });
let pending = empty();
let lastFlush = Date.now();
let lastCpu = process.cpuUsage();
let flushing = false;

export const istDay = (t = Date.now()) => new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10);

export function countCall(kind: "user" | "sync" | "acc") {
  if (kind === "user") pending.userCalls++;
  else if (kind === "acc") pending.accCalls = (pending.accCalls || 0) + 1;
  else pending.syncCalls++;
  if (Date.now() - lastFlush > FLUSH_MS) {
    try {
      after(() => flushUsage());
    } catch {
      // Outside a request: the next one writes it out.
    }
  }
}

export function countSnapshot(bytes: number) {
  pending.snapKB += bytes / 1024;
  pending.publishes++;
}

export async function flushUsage() {
  if (flushing) return;
  // A local copy (npm run dev) uses your computer, not Vercel: never counted.
  if (!process.env.VERCEL) {
    pending = empty();
    lastFlush = Date.now();
    takeReadBytes();
    return;
  }
  flushing = true;
  try {
    const cpu = process.cpuUsage(lastCpu);
    lastCpu = process.cpuUsage();
    const reads = takeReadBytes();
    const add = { ...pending, cpuMs: (cpu.user + cpu.system) / 1000, readKB: reads.n / 1024 };
    pending = empty();
    lastFlush = Date.now();
    const u = await readJson<Usage>(FILE, { days: {} });
    u.days ||= {};
    const day = istDay();
    const d = (u.days[day] ||= empty());
    for (const k of ["userCalls", "syncCalls", "accCalls", "cpuMs", "readKB", "snapKB", "publishes"] as const) d[k] = Math.round(((d[k] || 0) + (add[k] || 0)) * 10) / 10;
    const f = (d.files ||= {});
    for (const [name, bytes] of Object.entries(reads.files)) f[name] = Math.round((f[name] || 0) + bytes / 1024);
    // Keep 62 days.
    for (const k of Object.keys(u.days).sort().slice(0, -62)) delete u.days[k];
    await writeJson(FILE, u);
  } catch {
    // The meter must never break a request.
  } finally {
    flushing = false;
  }
}

export async function getUsage(): Promise<Usage> {
  return readJson<Usage>(FILE, { days: {} });
}

// Slow mode: SyncHub only does its scheduled reads (no extra runs) for the
// rest of the day once it has called this many times.
export async function slowMode(): Promise<boolean> {
  const u = await getUsage();
  const d = u.days?.[istDay()];
  return !!d && d.syncCalls + pending.syncCalls > SYNC_DAILY_LIMIT;
}
