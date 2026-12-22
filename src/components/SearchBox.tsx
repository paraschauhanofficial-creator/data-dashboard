"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, FolderOpen, MapPin, Search, Users } from "lucide-react";
import { authFetch } from "@/lib/auth-fetch";
import type { SearchHit } from "@/lib/project-view";

// Top-bar search over projects, IVION sites, teams and MOMs. Opens with the
// button, Ctrl+K or "/". Enter opens the first result.
export default function SearchBox() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = /input|textarea|select/i.test((e.target as HTMLElement)?.tagName || "") || (e.target as HTMLElement)?.isContentEditable;
      if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 0);
  }, [open]);

  // "?search=1" opens search (the Android app's Search shortcut).
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("search") !== "1") return;
    url.searchParams.delete("search");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    const t = setTimeout(() => setOpen(true), 0);
    return () => clearTimeout(t);
  }, []);

  // Search as you type (after a short pause).
  useEffect(() => {
    if (!open) return;
    const text = q.trim();
    if (text.length < 2) {
      const t0 = setTimeout(() => setHits([]), 0);
      return () => clearTimeout(t0);
    }
    const t = setTimeout(async () => {
      setBusy(true);
      const res = await authFetch(`/api/search?q=${encodeURIComponent(text)}`).catch(() => null);
      setBusy(false);
      if (res && res.ok) {
        setHits((await res.json()).hits || []);
        setSel(0);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, open]);

  const close = useCallback(() => {
    setOpen(false);
    setQ("");
    setHits([]);
  }, []);

  const hrefOf = (h: SearchHit): string => {
    if (h.kind === "project") return `/project/${encodeURIComponent(h.no)}`;
    if (h.kind === "site") return h.no ? `/project/${encodeURIComponent(h.no)}` : "/ivion";
    if (h.kind === "team") return h.no ? `/project/${encodeURIComponent(h.no)}` : "/time-tracking";
    return h.no ? `/project/${encodeURIComponent(h.no)}` : "/mom";
  };
  const go = (h: SearchHit) => {
    router.push(hrefOf(h));
    close();
  };

  const icon = (h: SearchHit) =>
    h.kind === "project" ? <FolderOpen size={15} /> : h.kind === "site" ? <MapPin size={15} /> : h.kind === "team" ? <Users size={15} /> : <FileText size={15} />;
  const group = (h: SearchHit) => (h.kind === "project" ? "Projects" : h.kind === "site" ? "IVION sites" : h.kind === "team" ? "Teams" : "MOMs");

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="relative flex h-9 items-center gap-2 rounded-lg border border-[var(--border)] px-2.5 text-sm text-[var(--muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
        aria-label="Search projects, sites, teams and MOMs"
      >
        <Search size={15} />
        <span className="hidden xl:inline">Search</span>
        <kbd className="hidden rounded border border-[var(--border)] px-1 text-[10px] text-[var(--faint)] xl:inline">Ctrl K</kbd>
      </button>

      {open && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/50 px-3 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && close()}>
          <div role="dialog" aria-label="Search" className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl shadow-black/50">
            <div className="flex items-center gap-2 border-b border-[var(--border)] px-3">
              <Search size={16} className="text-[var(--muted)]" />
              <input
                ref={input}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") close();
                  else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSel((s) => Math.min(s + 1, hits.length - 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSel((s) => Math.max(s - 1, 0));
                  } else if (e.key === "Enter" && hits[sel]) go(hits[sel]);
                }}
                placeholder="Project number, name, client, IVION site, team or MOM text"
                aria-label="Search"
                className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-[var(--faint)]"
              />
              {busy && <span className="text-xs text-[var(--faint)]">…</span>}
            </div>
            <div className="max-h-[60vh] overflow-y-auto py-1">
              {q.trim().length < 2 ? (
                <p className="px-4 py-3 text-sm text-[var(--muted)]">Type at least 2 characters, e.g. 769-22 or Mugar.</p>
              ) : hits.length === 0 && !busy ? (
                <p className="px-4 py-3 text-sm text-[var(--muted)]">Nothing found.</p>
              ) : (
                hits.map((h, i) => {
                  const first = i === 0 || group(hits[i - 1]) !== group(h);
                  return (
                    <div key={i}>
                      {first && <div className="px-4 pb-1 pt-2.5 text-[11px] font-medium text-[var(--faint)]">{group(h)}</div>}
                      <button
                        type="button"
                        onMouseEnter={() => setSel(i)}
                        onClick={() => go(h)}
                        className={`flex w-full items-start gap-3 px-4 py-2 text-left ${sel === i ? "bg-[var(--surface-2)]" : ""}`}
                      >
                        <span className="mt-0.5 text-[var(--muted)]">{icon(h)}</span>
                        <span className="min-w-0 flex-1">
                          {h.kind === "project" && (
                            <>
                              <span className="block text-sm">
                                <span className="num text-[var(--muted)]">{h.no}</span> {h.name}
                              </span>
                              <span className="block text-xs text-[var(--faint)]">{[h.client, h.status, h.where].filter(Boolean).join(" · ")}</span>
                            </>
                          )}
                          {h.kind === "site" && (
                            <>
                              <span className="block text-sm">{h.site}</span>
                              <span className="block text-xs text-[var(--faint)]">{h.no ? `${h.no} ${h.name || ""}` : "Not linked to a project"}</span>
                            </>
                          )}
                          {h.kind === "team" && (
                            <>
                              <span className="block text-sm">{h.team}</span>
                              <span className="block text-xs text-[var(--faint)]">{h.no ? `Project ${h.no}` : "Team in Teams"}</span>
                            </>
                          )}
                          {h.kind === "mom" && (
                            <>
                              <span className="block text-sm">
                                {h.fileName} <span className="text-[var(--faint)]">{h.momNo}</span>
                              </span>
                              <span className="block truncate text-xs text-[var(--faint)]">{h.snippet}</span>
                            </>
                          )}
                        </span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
