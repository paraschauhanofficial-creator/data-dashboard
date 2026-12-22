import { NextResponse } from "next/server";
import { adminSupabase } from "@/lib/synchub-store";
import { BIMSTREAM_EMAIL, MAX_PENDING, getRequests, saveRequests } from "@/lib/access-requests";
import { checkPushAlerts } from "@/lib/push-alerts";

export const dynamic = "force-dynamic";

// Public (no sign-in): someone with a BIMstream Inc email asks for access.
// It only records the request for an admin. It never creates an account, never
// sends anything to the person, and always gives the same answer, so it can't
// be used to find out who already has an account.
const DONE = { ok: true, message: "Request sent. An admin will check it and give you a password." };

// A light brake per server instance: at most 5 requests per address per 10 minutes.
const recent = new Map<string, number[]>();
function tooMany(ip: string): boolean {
  const now = Date.now();
  const list = (recent.get(ip) || []).filter((t) => now - t < 600_000);
  list.push(now);
  recent.set(ip, list);
  if (recent.size > 5000) recent.clear();
  return list.length > 5;
}

export async function POST(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  if (tooMany(ip)) {
    return NextResponse.json({ error: "Too many requests. Try again in a few minutes." }, { status: 429 });
  }

  let body: { name?: unknown; email?: unknown; website?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  // Hidden field that people never fill in: an automated form filler did.
  if (typeof body.website === "string" && body.website.trim()) return NextResponse.json(DONE);

  const email = String(body.email ?? "").trim().toLowerCase();
  const name = String(body.name ?? "").replace(/\s+/g, " ").trim();
  if (!BIMSTREAM_EMAIL.test(email) || email.length > 120) {
    return NextResponse.json({ error: "Use your BIMstream Inc email (name@bimstream.com)." }, { status: 400 });
  }
  if (name.length < 2 || name.length > 80) {
    return NextResponse.json({ error: "Enter your full name." }, { status: 400 });
  }

  // Already has an account: nothing to do (same answer, nothing revealed).
  const { data: existing } = await adminSupabase.from("profiles").select("id").ilike("email", email).limit(1);
  if (existing && existing.length) return NextResponse.json(DONE);

  const list = await getRequests();
  const open = list.find((r) => r.status === "pending" && r.email === email);
  if (open) return NextResponse.json(DONE); // asked already: one request is enough
  if (list.filter((r) => r.status === "pending").length >= MAX_PENDING) return NextResponse.json(DONE);

  list.unshift({
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    email,
    name,
    at: new Date().toISOString(),
    status: "pending",
  });
  await saveRequests(list);
  await checkPushAlerts(true); // admins' phones
  return NextResponse.json(DONE);
}
