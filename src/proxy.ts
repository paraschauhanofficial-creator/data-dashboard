import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isApproved } from "@/lib/approved";

// Runs on the server before every page loads.
// - Not signed in            -> sent to /login
// - Account switched off     -> signed out and sent to /login
// - /admin and not an admin  -> sent to the dashboard
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isLoginPage = path === "/login";
  const isMfaPage = path === "/mfa";

  function redirectTo(target: string) {
    const redirect = NextResponse.redirect(new URL(target, request.url));
    // keep any refreshed session cookies
    response.cookies.getAll().forEach((cookie) =>
      redirect.cookies.set(cookie)
    );
    return redirect;
  }

  if (!user) {
    // A sign-in whose refresh token is no longer valid (used up, revoked, or
    // replaced in another tab): drop the stale sign-in cookies so the browser
    // stops retrying it, and start again at the login page.
    if (userError && /refresh.?token|session.?not.?found|jwt/i.test(userError.message)) {
      const target = isLoginPage ? NextResponse.next({ request }) : NextResponse.redirect(new URL("/login", request.url));
      request.cookies
        .getAll()
        .filter((c) => c.name.startsWith("sb-"))
        .forEach((c) => target.cookies.set(c.name, "", { path: "/", maxAge: 0 }));
      return target;
    }
    return isLoginPage ? response : redirectTo("/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, is_active")
    .eq("id", user.id)
    .single();

  // Only accounts an admin created (approved) and left switched on.
  if (!isApproved(user) || !profile || profile.is_active !== true) {
    await supabase.auth.signOut();
    return isLoginPage ? response : redirectTo("/login");
  }

  // Two-factor: every page needs a session that passed the 6-digit code.
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const passedCode = aal?.currentLevel === "aal2";
  if (!passedCode) {
    return isMfaPage ? response : redirectTo("/mfa");
  }

  if (isLoginPage || isMfaPage) {
    return redirectTo("/");
  }

  if (path.startsWith("/admin") && profile?.role !== "admin") {
    return redirectTo("/");
  }

  return response;
}

export const config = {
  // Pages only: skip API routes (they check access themselves),
  // Next.js internals and static files.
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
