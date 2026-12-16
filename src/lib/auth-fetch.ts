import { supabase } from "@/lib/supabase";

// fetch() with the signed-in user's token. If the token has just expired
// (401), renew it once and try again, so a long-open page keeps working.
export async function authFetch(url: string, init: RequestInit = {}): Promise<Response | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return null;
  const go = (token: string) =>
    fetch(url, {
      ...init,
      cache: "no-store",
      headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` },
    });
  let res = await go(session.access_token);
  if (res.status === 401) {
    const { data, error } = await supabase.auth.refreshSession();
    if (data.session) res = await go(data.session.access_token);
    else if (error && /refresh.?token|session.?not.?found/i.test(error.message)) {
      await signInAgain();
      return null;
    }
  }
  return res;
}

// The sign-in can't be renewed any more (its refresh token was used up or
// revoked, e.g. an old tab): forget it in this browser and go to the login page.
let leaving = false;
export async function signInAgain() {
  if (leaving || typeof window === "undefined") return;
  leaving = true;
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  window.location.assign("/login");
}
