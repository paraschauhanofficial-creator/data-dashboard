import { createHash } from "crypto";

// Wakes SyncHub straight away, in every Chrome profile and on every computer
// where it runs, through a Supabase Realtime channel it listens on (no Vercel
// polling). The ping says only "check for work": the work itself still comes
// from the dashboard, behind the import secret. The channel's name comes from
// the import secret, so it can't be guessed.
export function wakeChannel(): string | null {
  const secret = process.env.TIJORI_IMPORT_SECRET;
  if (!secret) return null;
  return "synchub-" + createHash("sha256").update(`synchub-wake:${secret}`).digest("hex").slice(0, 24);
}

// Supabase address and public (anon) key for SyncHub to listen with; given
// only to SyncHub (import secret), never with any other key.
export function wakeListenInfo() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const channel = wakeChannel();
  return url && key && channel ? { url, key, channel } : null;
}

export async function wakeSyncHub(reason: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const channel = wakeChannel();
  if (!url || !key || !channel) return;
  await fetch(`${url}/realtime/v1/api/broadcast`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ topic: channel, event: "wake", payload: { reason: reason.slice(0, 40) } }] }),
    signal: AbortSignal.timeout(4000),
  }).catch(() => {});
}
