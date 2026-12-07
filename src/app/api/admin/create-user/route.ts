import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

const adminSupabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

const ALLOWED_ROLES = ["staff", "admin"];

export async function POST(req: Request) {
  try {
    // 1. Only a signed-in, active admin may create users.
    const token = req.headers
      .get("authorization")
      ?.replace(/^Bearer\s+/i, "");

    if (!token) {
      return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    }

    const {
      data: { user: caller },
      error: callerError,
    } = await adminSupabase.auth.getUser(token);

    if (callerError || !caller) {
      return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    }

    const { data: callerProfile } = await adminSupabase
      .from("profiles")
      .select("role, is_active")
      .eq("id", caller.id)
      .single();

    if (
      callerProfile?.role !== "admin" ||
      callerProfile?.is_active === false
    ) {
      return NextResponse.json(
        { error: "Only admins can create users" },
        { status: 403 }
      );
    }

    // 2. Check the new user's details.
    const { email, password, fullName, role } = await req.json();

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required" },
        { status: 400 }
      );
    }

    if (String(password).length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters" },
        { status: 400 }
      );
    }

    const newRole = ALLOWED_ROLES.includes(role) ? role : "staff";

    // 3. Create the login.
    const { data, error } = await adminSupabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    // 4. Save name and role on the profile.
    if (data.user) {
      await adminSupabase
        .from("profiles")
        .update({ full_name: fullName || null, role: newRole })
        .eq("id", data.user.id);
    }

    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "Failed to create user" },
      { status: 500 }
    );
  }
}
