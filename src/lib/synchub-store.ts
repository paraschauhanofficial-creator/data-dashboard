import { createClient } from "@supabase/supabase-js";
import { createHash, timingSafeEqual } from "crypto";
import { isApproved } from "@/lib/approved";

// Server-only storage for SyncHub settings and sync status.
// Uses a private Supabase Storage bucket (created automatically), so no
// database table or SQL setup is needed.

export type SyncSource = {
  kind: string;
  name: string;
  url: string;
  enabled: boolean;
};

export type SyncStatus = {
  lastSyncAt?: string;
  source?: string;
  received?: number;
  inserted?: number;
  skipped?: number;
  skippedFinished?: number;
  archivedExisting?: number;
};

// What the extension reports about each source, based on your open tabs.
export type SourceState = "in" | "out" | "unknown" | "off";

export type SyncProgress = { step: string; done: number; total: number };

export type Presence = {
  lastSeen?: string; // last check-in from the extension (ISO time)
  syncing?: boolean;
  progress?: SyncProgress | null; // what the running sync is doing
  version?: string;
  sources?: Record<string, SourceState>;
};

// What to do with Tijori projects that are already finished (Delivered etc.).
export type FinishedMode = "skip" | "archive";
export type SyncSettings = { finishedProjects: FinishedMode };
export const DEFAULT_SETTINGS: SyncSettings = { finishedProjects: "skip" };

export const DEFAULT_SOURCES: SyncSource[] = [
  {
    kind: "tijori",
    name: "Tijori",
    url: "https://tijori.cerqa.cloud/projects",
    enabled: true,
  },
  {
    kind: "navvis",
    name: "NavVis / IVION",
    url: "https://bimstream.iv.navvis.com/",
    enabled: true,
  },
  {
    kind: "teams",
    name: "Microsoft Teams",
    url: "https://teams.cloud.microsoft",
    enabled: true,
  },
];

const BUCKET = "synchub";

export const adminSupabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

let bucketReady = false;

async function ensureBucket() {
  if (bucketReady) return;
  const { error } = await adminSupabase.storage.createBucket(BUCKET, {
    public: false,
  });
  // "already exists" is fine; anything else is a real problem.
  if (error && !/exist/i.test(error.message)) throw new Error(error.message);
  bucketReady = true;
}

export async function readJson<T>(file: string, fallback: T): Promise<T> {
  await ensureBucket();
  const { data, error } = await adminSupabase.storage
    .from(BUCKET)
    .download(file, { cacheNonce: String(Date.now()) });
  if (error || !data) return fallback; // not written yet
  try {
    return JSON.parse(await data.text()) as T;
  } catch {
    return fallback;
  }
}

export async function writeJson(file: string, value: unknown) {
  await ensureBucket();
  const { error } = await adminSupabase.storage
    .from(BUCKET)
    // Compact (no indenting): smaller files, less work to read and write.
    .upload(file, JSON.stringify(value), {
      upsert: true,
      contentType: "application/json",
    });
  if (error) throw new Error(error.message);
}

export async function getSources(): Promise<SyncSource[]> {
  const stored = await readJson<SyncSource[]>("sources.json", []);
  // Merge stored values over the defaults so new source kinds always appear.
  const byKind = new Map(DEFAULT_SOURCES.map((s) => [s.kind, { ...s }]));
  for (const s of Array.isArray(stored) ? stored : []) {
    if (s && typeof s.kind === "string") byKind.set(s.kind, { ...byKind.get(s.kind), ...s });
  }
  // Never serve a blank URL when we know a sensible default.
  for (const d of DEFAULT_SOURCES) {
    const cur = byKind.get(d.kind);
    if (cur && !cur.url && d.url) cur.url = d.url;
  }
  // Microsoft moved Teams to teams.cloud.microsoft; upgrade the old address.
  const teams = byKind.get("teams");
  if (teams && /teams\.microsoft\.com\/?$/.test(teams.url)) teams.url = "https://teams.cloud.microsoft";
  return [...byKind.values()];
}

export async function saveSources(sources: SyncSource[]) {
  const clean = sources
    .filter((s) => s && typeof s.kind === "string" && s.kind.trim())
    .map((s) => ({
      kind: String(s.kind).trim(),
      name: String(s.name || s.kind).trim(),
      url: String(s.url || "").trim(),
      enabled: s.enabled !== false,
    }));
  await writeJson("sources.json", clean);
  return clean;
}

export async function getStatus(): Promise<SyncStatus> {
  return readJson<SyncStatus>("status.json", {});
}

export async function saveStatus(status: SyncStatus) {
  await writeJson("status.json", status);
}

export async function getSettings(): Promise<SyncSettings> {
  const stored = await readJson<Partial<SyncSettings>>("settings.json", {});
  return {
    finishedProjects: stored.finishedProjects === "archive" ? "archive" : "skip",
  };
}

export async function saveSettings(settings: Partial<SyncSettings>) {
  const clean: SyncSettings = {
    finishedProjects: settings.finishedProjects === "archive" ? "archive" : "skip",
  };
  await writeJson("settings.json", clean);
  return clean;
}

export async function getPresence(): Promise<Presence> {
  return readJson<Presence>("presence.json", {});
}

export async function savePresence(presence: Presence) {
  await writeJson("presence.json", presence);
}

// Who is calling? Either the SyncHub extension (shared secret) or a signed-in,
// active dashboard user (Supabase access token in the Authorization header).
// Same-length, constant-time comparison, so the secret can't be guessed by timing.
function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// The "aal" claim of a token that Supabase has already verified (getUser):
// "aal2" means this session passed the 6-digit two-factor code.
function assuranceLevel(token: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return typeof payload.aal === "string" ? payload.aal : null;
  } catch {
    return null;
  }
}

// Who may call the dashboard's data routes:
// - SyncHub, with the import secret;
// - a signed-in user whose account an admin created and left active, and whose
//   session passed the two-factor code.
type AuthResult = { ok: boolean; via?: "extension" | "user"; admin?: boolean; userId?: string; status?: number };

// A signed-in user's check (Supabase login + profile) is remembered for up to
// a minute per session token, never past the token's expiry: open tabs ask
// many times a minute, and each check cost dashboard CPU. Switching an account
// off takes effect within that minute.
const USER_CHECK_MS = 60_000;
const userChecks = new Map<string, { r: AuthResult; until: number }>();
function tokenExpiry(token: string): number {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return typeof payload.exp === "number" ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

export async function authorize(req: Request): Promise<AuthResult> {
  const secret = req.headers.get("x-import-secret");
  if (secret && process.env.TIJORI_IMPORT_SECRET && sameSecret(secret, process.env.TIJORI_IMPORT_SECRET)) {
    return { ok: true, via: "extension" };
  }

  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return { ok: false, status: 401 };

  const key = createHash("sha256").update(token).digest("hex");
  const now = Date.now();
  const hit = userChecks.get(key);
  if (hit && hit.until > now) return hit.r;
  const r = await checkUser(token);
  if (r.ok) {
    if (userChecks.size > 500) userChecks.clear();
    userChecks.set(key, { r, until: Math.min(now + USER_CHECK_MS, tokenExpiry(token)) });
  }
  return r;
}

async function checkUser(token: string): Promise<AuthResult> {
  const { data, error } = await adminSupabase.auth.getUser(token);
  if (error || !data.user) return { ok: false, status: 401 };

  if (assuranceLevel(token) !== "aal2") return { ok: false, status: 401 };
  if (!isApproved(data.user)) return { ok: false, status: 403 }; // not made by an admin

  const { data: profile } = await adminSupabase
    .from("profiles")
    .select("is_active, role")
    .eq("id", data.user.id)
    .single();
  if (!profile || profile.is_active !== true) return { ok: false, status: 403 };

  return { ok: true, via: "user", admin: profile.role === "admin", userId: data.user.id };
}
