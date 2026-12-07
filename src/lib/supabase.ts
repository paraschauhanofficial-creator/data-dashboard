import { createBrowserClient } from "@supabase/ssr";

// One shared browser client for the whole app.
// It keeps the login session in cookies, so the login page, every page,
// the server pages and the route protection (middleware.ts) all see the same session.
export const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);
