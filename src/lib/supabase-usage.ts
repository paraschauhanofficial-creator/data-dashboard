// Supabase's own usage figures for the whole organisation (the same numbers
// as Supabase → Usage), through its Management API:
//   GET /v2/organizations/{slug}/usage/meters/{meter}
// Needs, as Vercel environment variables:
//   SUPABASE_USAGE_TOKEN  a scoped personal access token that can only READ
//                         usage/billing for this organisation
//   SUPABASE_ORG_SLUG     the organisation's slug (in the Supabase URL)
//   SUPABASE_BILLING_DAY  optional: the day of the month the billing cycle
//                         starts (Supabase → Billing); without it, the last 30 days
// Asked at most every 15 minutes per server instance.

export type Meter = { total: number; unit: "bytes" | "count"; days: { day: string; q: number }[]; breakdown: { key: string; q: number }[] };
export type SupabaseUsage = {
  ok: boolean;
  error?: string;
  from: string;
  to: string;
  cycle: boolean; // true: since the billing cycle started; false: last 30 days
  egress?: Meter;
  logs?: Meter;
  storage?: Meter;
  limits: { egressBytes: number; logsBytes: number; storageBytes: number };
};

const GB = 1024 ** 3;
const LIMITS = { egressBytes: 5 * GB, logsBytes: 1 * GB, storageBytes: 1 * GB };
let cached: { at: number; data: SupabaseUsage } | null = null;

function windowNow(): { from: Date; to: Date; cycle: boolean } {
  const to = new Date();
  const day = Number(process.env.SUPABASE_BILLING_DAY || "");
  if (day >= 1 && day <= 28) {
    const from = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), day));
    if (from > to) from.setUTCMonth(from.getUTCMonth() - 1);
    return { from, to, cycle: true };
  }
  return { from: new Date(to.getTime() - 30 * 86_400_000), to, cycle: false };
}

async function meter(slug: string, token: string, id: string, from: Date, to: Date): Promise<Meter> {
  const url = `https://api.supabase.com/v2/organizations/${encodeURIComponent(slug)}/usage/meters/${id}?start_at=${encodeURIComponent(from.toISOString())}&end_at=${encodeURIComponent(to.toISOString())}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? "The usage token is not allowed to read usage" : `Supabase answered ${res.status}`);
  const j = await res.json();
  const a = j?.data?.attributes || {};
  const total = Number(a.summary?.quantity) || 0;
  return {
    total,
    unit: id === "egress" || id === "logs_ingested" || id === "storage_size" ? "bytes" : "count",
    days: (a.buckets || []).map((b: { start_at: string; quantity: number }) => ({ day: String(b.start_at).slice(0, 10), q: Number(b.quantity) || 0 })),
    breakdown: (a.summary?.breakdown || []).map((b: { key: string; quantity: number }) => ({ key: String(b.key), q: Number(b.quantity) || 0 })),
  };
}

// Supabase reports some meters in GB rather than bytes: bring them to bytes.
function toBytes(m: Meter): Meter {
  if (m.total > 0 && m.total < 10_000) {
    const f = GB;
    return { ...m, total: m.total * f, days: m.days.map((d) => ({ ...d, q: d.q * f })), breakdown: m.breakdown.map((b) => ({ ...b, q: b.q * f })) };
  }
  return m;
}

export async function supabaseUsage(): Promise<SupabaseUsage | null> {
  const token = process.env.SUPABASE_USAGE_TOKEN;
  const slug = process.env.SUPABASE_ORG_SLUG;
  if (!token || !slug) return null; // not set up
  if (cached && Date.now() - cached.at < 15 * 60_000) return cached.data;
  const { from, to, cycle } = windowNow();
  const base = { from: from.toISOString(), to: to.toISOString(), cycle, limits: LIMITS };
  try {
    const [egress, logs, storage] = await Promise.all([
      meter(slug, token, "egress", from, to),
      meter(slug, token, "logs_ingested", from, to).catch(() => undefined),
      meter(slug, token, "storage_size", from, to).catch(() => undefined),
    ]);
    const data: SupabaseUsage = { ok: true, ...base, egress: toBytes(egress), logs: logs && toBytes(logs), storage: storage && toBytes(storage) };
    cached = { at: Date.now(), data };
    return data;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not read Supabase usage", ...base };
  }
}
