"use client";

// Runs `fn` right away when the tab comes back after being hidden for more
// than a minute, and, when `ms` is more than 0, every `ms` while the tab is on
// screen (0: no timer, the page loads only when opened or shown again).
// Hidden tabs never ask the server (each ask costs Vercel CPU). Returns a
// cleanup function.
export function everyWhileVisible(fn: () => unknown, ms: number): () => void {
  let last = Date.now();
  const run = () => {
    last = Date.now();
    void fn();
  };
  const t = ms > 0 ? setInterval(() => document.visibilityState === "visible" && run(), ms) : undefined;
  const onShow = () => {
    if (document.visibilityState === "visible" && Date.now() - last > 60_000) run();
  };
  document.addEventListener("visibilitychange", onShow);
  return () => {
    clearInterval(t);
    document.removeEventListener("visibilitychange", onShow);
  };
}
