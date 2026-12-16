import { createBrowserClient } from "@supabase/ssr";

// One shared browser client for the whole app.
// It keeps the login session in cookies, so the login page, every page,
// the server pages and the route protection (middleware.ts) all see the same session.
export const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

// If the session's refresh token stops working (used up or revoked, e.g. by a
// second tab renewing it at the same moment), Supabase signs this browser out:
// go to the login page instead of leaving a page full of errors.
if (typeof window !== "undefined") {
  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT" && !/^\/(login|mfa)/.test(window.location.pathname)) {
      window.location.assign("/login");
    }
  });
}
