import { NextResponse } from "next/server";
import { adminSupabase, authorize } from "@/lib/synchub-store";
import { APPROVED_META } from "@/lib/approved";

const ALLOWED_ROLES = ["staff", "admin"];

export async function POST(req: Request) {
  try {
    // 1. Only a signed-in, active admin who passed the two-factor code.
    const auth = await authorize(req);
    if (!auth.ok || auth.via !== "user") {
      return NextResponse.json({ error: "Not signed in" }, { status: auth.status ?? 401 });
    }
    if (!auth.admin) {
      return NextResponse.json({ error: "Only admins can create users" }, { status: 403 });
    }

    // 2. Check the new user's details.
    const { email, password, fullName, role } = await req.json();

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required" },
        { status: 400 }
      );
    }

    if (String(password).length < 8) {
      return NextResponse.json(
        { error: "Password must be at least 8 characters" },
        { status: 400 }
      );
    }

    const newRole = ALLOWED_ROLES.includes(role) ? role : "staff";

    // 3. Create the login.
    const { data, error } = await adminSupabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: APPROVED_META, // made by an admin: allowed in
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    // 4. Save name and role on the profile.
    if (data.user) {
      // Created by an admin, so switched on. Upsert in case no profile row was made yet.
      await adminSupabase
        .from("profiles")
        .upsert({ id: data.user.id, full_name: fullName || null, role: newRole, is_active: true }, { onConflict: "id" });
    }

    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "Failed to create user" },
      { status: 500 }
    );
  }
}
