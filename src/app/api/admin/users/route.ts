import { NextResponse } from "next/server";
import { adminSupabase, authorize } from "@/lib/synchub-store";
import { APPROVED_META } from "@/lib/approved";

export const dynamic = "force-dynamic";

const ROLES = ["staff", "admin"];

// Admin actions on a user, done on the server only:
// - { action: "role", userId, role }      change role (staff / admin)
// - { action: "active", userId, active }  switch the account on or off
// - { action: "reset-2fa", userId }       remove their authenticator, so they set it up again
// - { action: "delete", userId }          delete the account and its sign-in (not yourself)
// - { action: "set-password", userId, password }  give the account a new password
// Only a signed-in, active admin whose session passed the two-factor code.
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") {
    return NextResponse.json({ error: "Not signed in" }, { status: auth.status ?? 401 });
  }
  if (!auth.admin) {
    return NextResponse.json({ error: "Only admins can do this" }, { status: 403 });
  }

  let body: { action?: string; userId?: string; role?: string; active?: boolean; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const userId = String(body.userId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(userId)) {
    return NextResponse.json({ error: "Unknown user" }, { status: 400 });
  }
  const self = userId === auth.userId;

  if (body.action === "role") {
    const role = String(body.role ?? "");
    if (!ROLES.includes(role)) return NextResponse.json({ error: "Unknown role" }, { status: 400 });
    if (self && role !== "admin") {
      return NextResponse.json({ error: "You can't remove your own admin role" }, { status: 400 });
    }
    const { error } = await adminSupabase.from("profiles").update({ role }).eq("id", userId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "active") {
    const active = body.active === true;
    if (self && !active) {
      return NextResponse.json({ error: "You can't switch off your own account" }, { status: 400 });
    }
    const { error } = await adminSupabase.from("profiles").update({ is_active: active }).eq("id", userId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    // An admin switching an account on also approves it (see lib/approved.ts).
    if (active) {
      const { data: u } = await adminSupabase.auth.admin.getUserById(userId);
      const meta = (u?.user?.app_metadata || {}) as Record<string, unknown>;
      if (meta.approved !== true) {
        const { error: metaError } = await adminSupabase.auth.admin.updateUserById(userId, { app_metadata: { ...meta, ...APPROVED_META } });
        if (metaError) return NextResponse.json({ error: metaError.message }, { status: 500 });
      }
    }
    // A switched-off account is refused at once by every page, data route and
    // database rule, even with a session still open.
    return NextResponse.json({ ok: true });
  }

  if (body.action === "reset-2fa") {
    const { data, error } = await adminSupabase.auth.admin.mfa.listFactors({ userId });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    for (const f of data.factors) {
      const { error: delError } = await adminSupabase.auth.admin.mfa.deleteFactor({ id: f.id, userId });
      if (delError) return NextResponse.json({ error: delError.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true, removed: data.factors.length });
  }

  if (body.action === "set-password") {
    const password = String(body.password ?? "");
    if (password.length < 12 || password.length > 72) {
      return NextResponse.json({ error: "Use a password of 12 to 72 characters." }, { status: 400 });
    }
    const { error } = await adminSupabase.auth.admin.updateUserById(userId, { password });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "delete") {
    if (self) {
      return NextResponse.json({ error: "You can't delete your own account" }, { status: 400 });
    }
    // Profile first: if records still point to this person, nothing is deleted and
    // the admin is told to switch the account off instead.
    const { error: profileError } = await adminSupabase.from("profiles").delete().eq("id", userId);
    if (profileError) {
      return NextResponse.json(
        { error: `Could not delete: ${profileError.message}. Switch the account to Inactive instead.` },
        { status: 409 }
      );
    }
    // Then the sign-in itself (also removes their two-factor and sessions).
    const { error: userError } = await adminSupabase.auth.admin.deleteUser(userId);
    if (userError && !/not.?found/i.test(userError.message)) {
      return NextResponse.json({ error: `Profile removed, but the sign-in wasn't: ${userError.message}` }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
