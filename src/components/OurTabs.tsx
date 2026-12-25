"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AppWindow, X } from "lucide-react";
import { SITE_LABEL, askTabs, hasBridge, siteOf, type OurTab } from "@/lib/synchub-tabs";

// Every link from the dashboard to another site (IVION, ACC, Tijori, Teams,
// SharePoint…) opens in one tab per site: with SyncHub on this computer, in
// its "BIMstream" tab group; without it, in a named tab per site. Ctrl /
// middle click still opens a normal new tab. Tabs you open yourself are not
// touched.
export function useOneTabPerSite() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.hasAttribute("download")) return;
      let url: URL;
      try {
        url = new URL(a.href, window.location.href);
      } catch {
        return;
      }
      if (!/^https?:$/.test(url.protocol) || url.origin === window.location.origin) return;
      if (hasBridge()) {
        e.preventDefault();
        void askTabs("open", { url: url.href });
      } else {
        // No SyncHub here: the browser reuses one tab per site by its name.
        a.target = `bimstream-${siteOf(url.href)}`;
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
}

// Top bar: the tabs the dashboard and SyncHub opened, by site; switch to one,
// close one, or close them all. Shown only where SyncHub is installed.
export default function OurTabsMenu() {
  const [open, setOpen] = useState(false);
  const [tabs, setTabs] = useState<OurTab[] | null>(null);
  const [there, setThere] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const r = await askTabs<{ ok: boolean; tabs: OurTab[] }>("list");
    if (r?.ok) {
      setThere(true);
      setTabs(r.tabs);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 1500);
    const again = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", again);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", again);
    };
  }, [load]);
  useEffect(() => {
    if (!open) return;
    const t = setInterval(load, 4000);
    const out = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", esc);
    return () => {
      clearInterval(t);
      document.removeEventListener("mousedown", out);
      document.removeEventListener("keydown", esc);
    };
  }, [open, load]);

  if (!there) return null;
  const n = tabs?.length || 0;
  const bySite = new Map<string, OurTab[]>();
  for (const t of tabs || []) bySite.set(t.site, [...(bySite.get(t.site) || []), t]);
  const act = async (action: string, tabId?: number) => {
    await askTabs(action, tabId != null ? { tabId } : {});
    void load();
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          void load();
        }}
        aria-expanded={open}
        aria-label={`Tabs opened from the dashboard: ${n}`}
        title="Tabs opened from the dashboard and SyncHub"
        className="flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 text-sm text-[var(--muted)] hover:text-[var(--text)]"
      >
        <AppWindow size={15} />
        <span className="num text-xs">{n}</span>
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-50 w-[min(22rem,92vw)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl shadow-black/40">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-3.5 py-2.5">
            <div>
              <p className="text-sm font-semibold">Opened from the dashboard</p>
              <p className="text-[11px] text-[var(--faint)]">In the &quot;BIMstream&quot; tab group · your own tabs are not shown</p>
            </div>
            {n > 0 && (
              <button type="button" onClick={() => confirm(`Close all ${n} tabs the dashboard and SyncHub opened?`) && act("closeAll")} className="text-xs text-[var(--muted)] hover:text-[var(--red)]">
                Close all
              </button>
            )}
          </div>
          {!n ? (
            <p className="px-3.5 py-4 text-sm text-[var(--muted)]">No tabs open. Links to IVION, ACC, Tijori and Teams open here, one tab per site.</p>
          ) : (
            <ul className="max-h-[60vh] overflow-y-auto py-1">
              {[...bySite.entries()].map(([site, list]) => (
                <li key={site}>
                  <p className="px-3.5 pb-1 pt-2 text-[11px] font-medium text-[var(--faint)]">{SITE_LABEL[site] || site}</p>
                  {list.map((t) => (
                    <div key={t.tabId} className="group flex items-center gap-2 px-2">
                      <button type="button" onClick={() => act("focus", t.tabId)} className="min-w-0 flex-1 truncate rounded-md px-1.5 py-1.5 text-left text-[13px] hover:bg-[var(--surface-2)]" title={t.url}>
                        {t.title || t.url}
                        {t.by === "synchub" && <span className="ml-1.5 text-[10.5px] text-[var(--faint)]">SyncHub</span>}
                      </button>
                      <button type="button" onClick={() => act("close", t.tabId)} aria-label={`Close ${t.title}`} className="rounded p-1 text-[var(--faint)] opacity-60 hover:text-[var(--red)] group-hover:opacity-100">
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
