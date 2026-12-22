"use client";

import { authFetch } from "@/lib/auth-fetch";

// When the dashboard runs inside the BIMstream Android app, Capacitor's
// bridge is on `window.Capacitor`. These helpers talk to the app's push
// plugin through it; in a normal browser they do nothing.

type Bridge = {
  isNativePlatform?: () => boolean;
  nativePromise: (plugin: string, method: string, options?: object) => Promise<unknown>;
  addListener: (plugin: string, event: string, cb: (data: unknown) => void) => { remove: () => Promise<void> };
};

const KEY = "bs-push-token";
let started = false;

export function nativeApp(): Bridge | null {
  if (typeof window === "undefined") return null;
  const cap = (window as unknown as { Capacitor?: Bridge }).Capacitor;
  return cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform() ? cap : null;
}

// Ask for notification permission, register this phone and send its token to
// the dashboard (tied to the signed-in user). Tapping a notification opens
// its page. Once per app start.
export async function startPush(open: (href: string) => void) {
  const cap = nativeApp();
  if (!cap || started) return;
  started = true;

  cap.addListener("PushNotifications", "registration", async (d) => {
    const token = (d as { value?: string })?.value;
    if (!token) return;
    const res = await authFetch("/api/push/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, device: "Android" }),
    }).catch(() => null);
    if (res?.ok) {
      try {
        localStorage.setItem(KEY, token);
      } catch {}
    }
  });
  cap.addListener("PushNotifications", "pushNotificationActionPerformed", (d) => {
    const href = (d as { notification?: { data?: { href?: string } } })?.notification?.data?.href;
    // Only pages of this dashboard.
    if (typeof href === "string" && href.startsWith("/") && !href.startsWith("//")) open(href);
  });

  try {
    // A build without Firebase can't receive pushes (and its push plugin
    // would crash if asked to register).
    const info = (await cap.nativePromise("BimApp", "info").catch(() => null)) as { push?: boolean } | null;
    if (!info?.push) return;
    let perm = (await cap.nativePromise("PushNotifications", "checkPermissions")) as { receive?: string };
    if (perm?.receive !== "granted") perm = (await cap.nativePromise("PushNotifications", "requestPermissions")) as { receive?: string };
    if (perm?.receive !== "granted") return;
    await cap
      .nativePromise("PushNotifications", "createChannel", {
        id: "alerts",
        name: "Dashboard alerts",
        description: "Deliveries, IVION, Teams and MOM updates",
        importance: 4,
        visibility: 0, // private: hidden on a locked screen that hides sensitive content
      })
      .catch(() => {});
    await cap.nativePromise("PushNotifications", "register");
  } catch {
    // Built without Firebase, or not allowed: the app works without pushes.
  }
}

// Before signing out: this phone stops getting this user's notifications.
export async function stopPush() {
  const cap = nativeApp();
  if (!cap) return;
  let token: string | null = null;
  try {
    token = localStorage.getItem(KEY);
    localStorage.removeItem(KEY);
  } catch {}
  if (token)
    await authFetch("/api/push/register", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    }).catch(() => null);
  const info = (await cap.nativePromise("BimApp", "info").catch(() => null)) as { push?: boolean } | null;
  if (info?.push) await cap.nativePromise("PushNotifications", "unregister").catch(() => {});
  started = false;
}
