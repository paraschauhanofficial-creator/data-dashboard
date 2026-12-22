import { createSign } from "node:crypto";
import { adminSupabase, readJson, writeJson } from "@/lib/synchub-store";
import { isApproved } from "@/lib/approved";

// Push notifications to the BIMstream Android app, through Firebase Cloud
// Messaging (FCM).
//
// - The app registers its phone's FCM token here (POST /api/push/register),
//   tied to the signed-in user. Signing out removes it.
// - New bell notes, and new delivery / access-request alerts, are pushed.
// - Before each send, every user is checked again: only accounts that are
//   still approved and active get anything.
// - Only a short title is sent, never note bodies; on the lock screen Android
//   hides even that unless the phone is set to show private content.
//
// Turned on by the FCM_SERVICE_ACCOUNT_B64 setting on Vercel (the Firebase
// service account JSON, base64). Without it nothing is sent.

const FILE = "push-tokens.json";
const STATE = "push-state.json";
const MAX_PER_USER = 5; // phones per person
const MAX_TOKENS = 200;

export type PushToken = { token: string; userId: string; admin: boolean; at: string; device?: string };
type Store = { tokens?: PushToken[] };
type Message = { id: string; title: string; href?: string; adminOnly?: boolean };

const validToken = (t: unknown): t is string => typeof t === "string" && /^[\w:.-]{20,4096}$/.test(t);

export async function getTokens(): Promise<PushToken[]> {
  const s = await readJson<Store>(FILE, {});
  return Array.isArray(s.tokens) ? s.tokens : [];
}

export async function registerToken(userId: string, admin: boolean, token: unknown, device?: unknown) {
  if (!validToken(token)) throw new Error("Invalid token");
  const list = (await getTokens()).filter((t) => t.token !== token);
  const mine = list.filter((t) => t.userId === userId).sort((a, b) => b.at.localeCompare(a.at));
  const keep = new Set(mine.slice(0, MAX_PER_USER - 1).map((t) => t.token));
  const next = list.filter((t) => t.userId !== userId || keep.has(t.token));
  next.push({
    token,
    userId,
    admin,
    at: new Date().toISOString(),
    device: typeof device === "string" ? device.slice(0, 60) : undefined,
  });
  await writeJson(FILE, { tokens: next.slice(-MAX_TOKENS) });
}

export async function removeToken(userId: string, token: unknown) {
  const list = await getTokens();
  const next = list.filter((t) => !(t.token === token && t.userId === userId));
  if (next.length !== list.length) await writeJson(FILE, { tokens: next });
}

export const pushConfigured = () => !!process.env.FCM_SERVICE_ACCOUNT_B64;

// ---- Firebase access token (service account -> OAuth, cached ~50 min) ----

type ServiceAccount = { project_id: string; client_email: string; private_key: string };
let account: ServiceAccount | null = null;
let access: { token: string; until: number } | null = null;

function serviceAccount(): ServiceAccount | null {
  if (account) return account;
  const b64 = process.env.FCM_SERVICE_ACCOUNT_B64;
  if (!b64) return null;
  try {
    const j = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
    if (j.project_id && j.client_email && j.private_key) account = j;
  } catch {
    // left null: pushes are off
  }
  return account;
}

async function accessToken(sa: ServiceAccount): Promise<string | null> {
  if (access && Date.now() < access.until) return access.token;
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const sig = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key).toString("base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${sig}`,
    }),
  });
  if (!res.ok) return null;
  const j = await res.json();
  access = { token: j.access_token, until: Date.now() + Math.min(3000, (j.expires_in || 3600) - 300) * 1000 };
  return access.token;
}

// ---- Who may receive -----------------------------------------------------

// Users whose account is still approved and active right now, and whether
// each is an admin (from the profile, not from what was true at sign-up).
async function liveUsers(ids: string[]): Promise<Map<string, { admin: boolean }>> {
  const out = new Map<string, { admin: boolean }>();
  if (!ids.length) return out;
  const { data: profiles } = await adminSupabase.from("profiles").select("id, is_active, role").in("id", ids);
  for (const p of profiles || []) {
    if (p.is_active !== true) continue;
    const { data } = await adminSupabase.auth.admin.getUserById(p.id);
    if (data?.user && isApproved(data.user)) out.set(p.id, { admin: p.role === "admin" });
  }
  return out;
}

// ---- Sending -------------------------------------------------------------

async function send(messages: Message[]) {
  const sa = serviceAccount();
  if (!sa || !messages.length) return;
  const tokens = await getTokens();
  if (!tokens.length) return;
  const users = await liveUsers([...new Set(tokens.map((t) => t.userId))]);
  const auth = await accessToken(sa);
  if (!auth) return;

  const dead = new Set<string>();
  const jobs: Promise<void>[] = [];
  for (const t of tokens) {
    const u = users.get(t.userId);
    if (!u) {
      dead.add(t.token); // account switched off or no longer approved
      continue;
    }
    for (const m of messages) {
      if (m.adminOnly && !u.admin) continue;
      jobs.push(
        (async () => {
          const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
            method: "POST",
            headers: { authorization: `Bearer ${auth}`, "content-type": "application/json" },
            body: JSON.stringify({
              message: {
                token: t.token,
                notification: { title: m.title.slice(0, 120) },
                data: { href: m.href && m.href.startsWith("/") ? m.href : "/" },
                android: {
                  priority: "high",
                  notification: {
                    channel_id: "alerts",
                    icon: "ic_stat_notify",
                    color: "#4C9FFF",
                    visibility: "PRIVATE",
                    tag: m.id.slice(0, 60),
                  },
                },
              },
            }),
          }).catch(() => null);
          if (res && (res.status === 404 || res.status === 400)) {
            const txt = await res.text().catch(() => "");
            if (/UNREGISTERED|registration-token-not-registered|INVALID_ARGUMENT/.test(txt)) dead.add(t.token);
          }
        })()
      );
    }
  }
  await Promise.all(jobs);
  if (dead.size) {
    const now = await getTokens();
    await writeJson(FILE, { tokens: now.filter((t) => !dead.has(t.token)) });
  }
}

// New bell notes, as notify() writes them. Routine ones (a sync finished,
// Tijori field changes) stay in the bell only.
export async function pushNotes(notes: { id: string; kind: string; level: string; title: string; href?: string }[]) {
  if (!pushConfigured()) return;
  const worth = notes.filter((n) => n.kind !== "sync" && !(n.kind === "tijori" && n.level === "info"));
  if (!worth.length) return;
  // Several at once (one SyncHub read): one push saying so, not a pile.
  const msgs: Message[] =
    worth.length > 3
      ? [{ id: `batch-${worth[0].id}`, title: `${worth.length} new updates on the dashboard`, href: "/todo" }]
      : worth.map((n) => ({ id: n.id, title: n.title, href: n.href }));
  await send(msgs);
}

// Live alerts (overdue / at-risk deliveries, access requests): pushed when
// something new joins them, not every time they are looked at.
type AlertState = { overdue?: string[]; risk?: string[]; requests?: string[]; checkedAt?: number };
const CHECK_EVERY_MS = 10 * 60_000;

export async function pushAlerts(
  read: () => Promise<{ overdue: string[]; risk: string[]; requests: string[] }>,
  opts: { force?: boolean } = {}
) {
  if (!pushConfigured()) return;
  const st = await readJson<AlertState>(STATE, {});
  if (!opts.force && st.checkedAt && Date.now() - st.checkedAt < CHECK_EVERY_MS) return;
  const now = await read();
  const first = !st.checkedAt; // the first check only records what is already there
  const added = (prev: string[] | undefined, cur: string[]) => cur.filter((x) => !(prev || []).includes(x));
  const msgs: Message[] = [];
  if (!first) {
    const o = added(st.overdue, now.overdue);
    const r = added(st.risk, now.risk).filter((x) => !now.overdue.includes(x));
    const q = added(st.requests, now.requests);
    if (o.length) msgs.push({ id: `overdue-${o.join(",")}`, title: o.length === 1 ? `Delivery overdue: ${o[0]}` : `${o.length} deliveries are now overdue`, href: "/pipeline" });
    if (r.length) msgs.push({ id: `risk-${r.join(",")}`, title: r.length === 1 ? `Delivery at risk: ${r[0]}` : `${r.length} deliveries are now at risk`, href: "/pipeline" });
    if (q.length) msgs.push({ id: `req-${q.join(",")}`, title: q.length === 1 ? "Someone is asking for dashboard access" : `${q.length} people are asking for dashboard access`, href: "/admin", adminOnly: true });
  }
  await writeJson(STATE, { overdue: now.overdue, risk: now.risk, requests: now.requests, checkedAt: Date.now() });
  await send(msgs);
}
