"use client";

// The tabs the dashboard and SyncHub open in this browser (SyncHub keeps them
// in one "BIMstream" tab group, one tab per site). Talks to this computer's
// SyncHub through its bridge; nothing goes to the server. Without SyncHub
// (phone, another browser) links open as usual, one named tab per site.

export type OurTab = { tabId: number; site: string; by: string; title: string; url: string; active: boolean };

// Set once SyncHub has answered this page (any SyncHub reply counts).
let bridge = false;
if (typeof window !== "undefined") {
  window.addEventListener("message", (e) => {
    if (e.source === window && e.data?.source === "synchub" && e.data.reply) bridge = true;
  });
}
export const hasBridge = () => bridge;

export function askTabs<T = unknown>(action: string, extra: Record<string, unknown> = {}, ms = 1500): Promise<T | null> {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const done = (v: T | null) => {
      window.removeEventListener("message", on);
      clearTimeout(t);
      resolve(v);
    };
    const on = (e: MessageEvent) => {
      if (e.source === window && e.data?.source === "synchub" && e.data.id === id) done((e.data.reply as T) || null);
    };
    window.addEventListener("message", on);
    const t = setTimeout(() => done(null), ms);
    window.postMessage({ source: "bimstream-dashboard", type: "synchub-tabs", action, id, ...extra }, window.location.origin);
  });
}

export function siteOf(url: string): string {
  let h = "";
  try {
    h = new URL(url).hostname.toLowerCase();
  } catch {
    return "other";
  }
  if (/navvis|ivion/.test(h)) return "ivion";
  if (/autodesk\.com$/.test(h)) return "acc";
  if (/cerqa|tijori/.test(h)) return "tijori";
  if (/teams\.(microsoft|cloud\.microsoft|live)|^teams\./.test(h)) return "teams";
  if (/sharepoint\.com$|onedrive|office\.com$|officeapps/.test(h)) return "sharepoint";
  return h.replace(/^www\./, "") || "other";
}

export const SITE_LABEL: Record<string, string> = { ivion: "IVION", acc: "ACC", tijori: "Tijori", teams: "Teams", sharepoint: "SharePoint / OneDrive", dashboard: "Dashboard" };

// A button on the ACC backup page: this computer's SyncHub starts at once,
// without waiting for its next check-in. null: no SyncHub in this browser.
export function kickSyncHub(what: "acc" | "accUpload" | "accStop", ms = 2500): Promise<{ ok: boolean; reason?: string } | null> {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const done = (v: { ok: boolean; reason?: string } | null) => {
      window.removeEventListener("message", on);
      clearTimeout(t);
      resolve(v);
    };
    const on = (e: MessageEvent) => {
      if (e.source === window && e.data?.source === "synchub" && e.data.id === id) done(e.data.reply || null);
    };
    window.addEventListener("message", on);
    const t = setTimeout(() => done(null), ms);
    window.postMessage({ source: "bimstream-dashboard", type: "synchub-run", what, id }, window.location.origin);
  });
}
