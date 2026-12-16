import { NextResponse } from "next/server";
import { adminSupabase, authorize } from "@/lib/synchub-store";
import { getRequests, saveRequests } from "@/lib/access-requests";
import { APPROVED_META } from "@/lib/approved";

export const dynamic = "force-dynamic";

const ROLES = ["staff", "admin"];

async function adminOnly(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return { error: NextResponse.json({ error: "Not signed in" }, { status: auth.status ?? 401 }) };
  if (!auth.admin) return { error: NextResponse.json({ error: "Only admins can do this" }, { status: 403 }) };
  const { data } = await adminSupabase.from("profiles").select("email").eq("id", auth.userId!).single();
  return { by: data?.email || auth.userId! };
}

// The access requests: pending ones first, then the last handled ones.
export async function GET(req: Request) {
  const who = await adminOnly(req);
  if (who.error) return who.error;
  const list = await getRequests();
  return NextResponse.json({
    pending: list.filter((r) => r.status === "pending").sort((a, b) => a.at.localeCompare(b.at)),
    handled: list.filter((r) => r.status !== "pending").slice(0, 10),
  });
}

// { action: "create", id, password, role }  make the account with this password
// { action: "decline", id }                   turn the request down
export async function POST(req: Request) {
  const who = await adminOnly(req);
  if (who.error) return who.error;

  let body: { action?: string; id?: string; password?: string; role?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const list = await getRequests();
  const r = list.find((x) => x.id === body.id && x.status === "pending");
  if (!r) return NextResponse.json({ error: "This request is no longer waiting." }, { status: 404 });
  const now = new Date().toISOString();

  if (body.action === "decline") {
    r.status = "declined";
    r.handledAt = now;
    r.handledBy = who.by;
    await saveRequests(list);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "create") {
    const password = String(body.password ?? "");
    const role = ROLES.includes(String(body.role)) ? String(body.role) : "staff";
    if (password.length < 12) {
      return NextResponse.json({ error: "Use a password of at least 12 characters." }, { status: 400 });
    }

    const { data, error } = await adminSupabase.auth.admin.createUser({
      email: r.email,
      password,
      email_confirm: true, // the admin vouches for the person: no confirmation email
      user_metadata: { full_name: r.name },
      app_metadata: APPROVED_META, // made by an admin: allowed in
    });
    if (error || !data.user) {
      const msg = /already|registered|exists/i.test(error?.message || "")
        ? "An account with this email already exists."
        : error?.message || "Could not create the account.";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const { error: profileError } = await adminSupabase
      .from("profiles")
      .upsert({ id: data.user.id, email: r.email, full_name: r.name, role, is_active: true }, { onConflict: "id" });
    if (profileError) {
      return NextResponse.json({ error: `Account made, but its profile wasn't: ${profileError.message}` }, { status: 500 });
    }

    r.status = "created";
    r.handledAt = now;
    r.handledBy = who.by;
    await saveRequests(list);
    return NextResponse.json({ ok: true, email: r.email, name: r.name });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
