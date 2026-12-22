"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { authFetch } from "@/lib/auth-fetch";
import { everyWhileVisible } from "@/lib/every-while-visible";

export type NoteLevel = "info" | "success" | "warning" | "error";
export type Note = { id: string; at: string; seen?: string; kind: string; level: NoteLevel; title: string; body?: string; href?: string };
export type Alert = { id: string; level: "info" | "warning" | "error"; title: string; body?: string; href?: string };
export type Process = { id: string; kind: string; title: string; step?: string; done?: number; total?: number; href?: string };
export type Toast = Note & { leaving?: boolean };

const SEEN_KEY = "notes-seen-at";
const readSeen = () => {
  try {
    return localStorage.getItem(SEEN_KEY) || "";
  } catch {
    return "";
  }
};

// Polls /api/notifications for the navbar: stored notes, live alerts and
// running processes. New notes that arrive while the page is open pop up
// as toasts (the hourly "IVION read finished" stays in the bell only).
export function useNotifications() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [processes, setProcesses] = useState<Process[]>([]);
  const [seenAt, setSeenAt] = useState<string>("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [loaded, setLoaded] = useState(false);
  const known = useRef<Set<string> | null>(null);

  const dismiss = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const poll = useCallback(async () => {
    try {
      const res = await authFetch("/api/notifications");
      if (!res || !res.ok) return;
      const d = await res.json();
      const list: Note[] = d.notes || [];
      if (known.current) {
        // Pop up only what actually happened recently: older events found
        // late go straight into the list, at their own date.
        const fresh = list.filter((n) => !known.current!.has(n.id) && !(n.kind === "sync" && n.level === "info") && Date.now() - Date.parse(n.at) < 2 * 3600000);
        if (fresh.length) {
          setToasts((t) => [...fresh.slice(0, 3).reverse(), ...t].slice(0, 4));
          for (const n of fresh.slice(0, 3)) setTimeout(() => dismiss(n.id), n.level === "error" || n.level === "warning" ? 12000 : 7000);
        }
      }
      known.current = new Set(list.map((n) => n.id));
      setNotes(list);
      setAlerts(d.alerts || []);
      setProcesses(d.processes || []);
      setLoaded(true);
    } catch {
      // Keep the last state on a network hiccup.
    }
  }, [dismiss]);

  // Asks when the page opens, and when you come back to it after a minute or
  // more (switching tabs or clicking into the window), never more often.
  useEffect(() => {
    setSeenAt(readSeen());
    poll();
    const stop = everyWhileVisible(poll, 0);
    let last = Date.now();
    const onFocus = () => {
      if (Date.now() - last < 60_000) return;
      last = Date.now();
      poll();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      stop();
      window.removeEventListener("focus", onFocus);
    };
  }, [poll]);

  const markAllRead = useCallback(() => {
    const at = new Date().toISOString();
    try {
      localStorage.setItem(SEEN_KEY, at);
    } catch {}
    setSeenAt(at);
  }, []);

  const unread = notes.filter((n) => !seenAt || n.at > seenAt).length;
  const urgent = alerts.filter((a) => a.level !== "info").length;

  return { notes, alerts, processes, seenAt, unread, urgent, toasts, dismiss, markAllRead, loaded };
}
