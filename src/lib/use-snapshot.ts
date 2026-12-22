"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { authFetch } from "@/lib/auth-fetch";

// Reads a page's saved result (see lib/snapshots.ts):
//  1. shows this browser's last copy straight away;
//  2. reads the tiny index from Supabase; downloads the result only if it changed;
//  3. listens on the Supabase "updated" channel and reloads only when told.
// No timers, no polling, no Vercel call. If the direct read is not allowed
// (the storage policy is not set up yet) it asks the page's API instead.

const BUCKET = "synchub";
const CHANNEL = "bs-updates";
type Index = Record<string, { v: string; at: string; kb: number }>;

// ---- this browser's copy (IndexedDB) ---------------------------------------

function db(): Promise<IDBDatabase | null> {
  return new Promise((res) => {
    try {
      const r = indexedDB.open("bimstream-snap", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("snap");
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch {
      res(null);
    }
  });
}
async function cacheGet<T>(key: string): Promise<{ v: string; data: T } | null> {
  const d = await db();
  if (!d) return null;
  return new Promise((res) => {
    const q = d.transaction("snap").objectStore("snap").get(key);
    q.onsuccess = () => res((q.result as { v: string; data: T }) || null);
    q.onerror = () => res(null);
  });
}
async function cachePut(key: string, value: unknown) {
  const d = await db();
  if (!d) return;
  try {
    d.transaction("snap", "readwrite").objectStore("snap").put(value, key);
  } catch {}
}

// ---- the index, shared by every page open in this tab ----------------------

let indexAt = 0;
let indexPromise: Promise<Index | null> | null = null;
function readIndex(force = false): Promise<Index | null> {
  if (!force && indexPromise && Date.now() - indexAt < 5000) return indexPromise;
  indexAt = Date.now();
  indexPromise = (async () => {
    const { data, error } = await supabase.storage.from(BUCKET).download("snap/index.json", { cacheNonce: String(Date.now()) } as never);
    if (error || !data) return null;
    return JSON.parse(await data.text()) as Index;
  })().catch(() => null);
  return indexPromise;
}

async function readSnap<T>(name: string, v: string): Promise<T | null> {
  const { data, error } = await supabase.storage.from(BUCKET).download(`snap/${name}.json.gz`, { cacheNonce: v } as never);
  if (error || !data) return null;
  const text = await new Response(data.stream().pipeThrough(new DecompressionStream("gzip"))).text();
  return JSON.parse(text) as T;
}

// ---- "updated" messages: one channel for the whole tab ---------------------

type Listener = (names: string[]) => void;
const listeners = new Set<Listener>();
let channelOn = false;
function listen(fn: Listener) {
  listeners.add(fn);
  if (!channelOn) {
    channelOn = true;
    supabase
      .channel(CHANNEL)
      .on("broadcast", { event: "updated" }, (m) => {
        const names = Array.isArray(m.payload?.names) ? (m.payload.names as string[]) : [];
        indexAt = 0; // the next read gets the new index
        listeners.forEach((l) => l(names));
      })
      .subscribe();
  }
  return () => {
    listeners.delete(fn);
  };
}

/** Told when saved results (or SyncHub's status, "presence") change. */
export function subscribeUpdates(fn: (names: string[]) => void) {
  return listen(fn);
}

export type SnapState<T> = { data: T | null; updatedAt: string | null; loading: boolean; error: string | null; refresh: () => void };

/**
 * @param name     saved result, e.g. "timetracking"
 * @param fallback the API route with the same data (used until the storage policy exists)
 */
export function useSnapshot<T>(name: string, fallback: string): SnapState<T> {
  const [data, setData] = useState<T | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const have = useRef<string | null>(null); // version shown now
  const busy = useRef(false);

  const load = useCallback(
    async (force = false) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const index = await readIndex(force);
        const entry = index?.[name];
        if (entry) {
          if (entry.v !== have.current) {
            const fresh = await readSnap<T>(name, entry.v);
            if (fresh) {
              have.current = entry.v;
              setData(fresh);
              setUpdatedAt(entry.at);
              setError(null);
              cachePut(name, { v: entry.v, at: entry.at, data: fresh });
            }
          }
        } else if (!have.current || force) {
          // No saved result readable: the page's API.
          const res = await authFetch(fallback).catch(() => null);
          if (res?.ok) {
            const body = (await res.json()) as T;
            have.current = "api";
            setData(body);
            setUpdatedAt(new Date().toISOString());
            setError(null);
          } else if (!have.current) setError("Could not load. Check your connection.");
        }
      } catch (e) {
        if (!have.current) setError(e instanceof Error ? e.message : "Could not load");
      } finally {
        busy.current = false;
        setLoading(false);
      }
    },
    [name, fallback]
  );

  useEffect(() => {
    let alive = true;
    // 1. Last copy from this browser, at once.
    cacheGet<T>(name).then((c) => {
      if (alive && c && !have.current) {
        setData(c.data);
        setUpdatedAt((c as unknown as { at?: string }).at || null);
        setLoading(false);
        have.current = c.v;
      }
      // 2. Check for a newer one.
      if (alive) load();
    });
    // 3. Told about a change: reload. Coming back to the tab: check (cheap).
    const off = listen((names) => names.includes(name) && load(true));
    let lastLook = Date.now();
    const onShow = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLook > 60_000) {
        lastLook = Date.now();
        load();
      }
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      off();
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [name, load]);

  return { data, updatedAt, loading, error, refresh: () => load(true) };
}

// ---- for pages that keep their own state ------------------------------------

const lastGot = new Map<string, { v: string; at: string; data: unknown }>();

/**
 * The saved result's data (downloaded only when it changed since this tab last
 * had it), or the API's answer when the saved result can't be read.
 */
export async function getSnapshot<T>(name: string, fallback: string): Promise<T | null> {
  const index = await readIndex();
  const entry = index?.[name];
  if (entry) {
    const mine = lastGot.get(name);
    if (mine && mine.v === entry.v) return mine.data as T;
    const fresh = await readSnap<T>(name, entry.v).catch(() => null);
    if (fresh) {
      lastGot.set(name, { v: entry.v, at: entry.at, data: fresh });
      cachePut(name, { v: entry.v, at: entry.at, data: fresh });
      return fresh;
    }
  }
  const res = await authFetch(fallback).catch(() => null);
  if (!res) return null;
  if (!res.ok) throw new Error(`Could not load (${res.status})`);
  return (await res.json()) as T;
}

/** When the saved result was last updated (from the index), if known. */
export function snapshotTime(name: string): string | null {
  return lastGot.get(name)?.at || null;
}

/**
 * Calls `reload` when one of these saved results is updated (told through
 * Supabase Realtime), and when the tab is shown again after a minute away.
 */
export function useSnapshotUpdates(names: string[], reload: () => void) {
  const key = names.join(",");
  useEffect(() => {
    const list = key.split(",");
    const off = listen((changed) => changed.some((n) => list.includes(n)) && reload());
    let lastLook = Date.now();
    const onShow = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLook > 60_000) {
        lastLook = Date.now();
        indexAt = 0;
        reload();
      }
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      off();
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [key, reload]);
}
