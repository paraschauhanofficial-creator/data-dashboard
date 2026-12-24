"use client";

import Link from "next/link";
import { ProjectLinks } from "@/components/ui/ProjectFocus";
import { useEffect, useRef, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import Pill from "@/components/ui/Pill";
import { authFetch } from "@/lib/auth-fetch";
import type { ProjectView } from "@/lib/timetracking";

// A project's details from Tijori in a side panel: status, dates, area,
// deliverables and notes, its people, its Time Tracker hours, its team in
// Teams, and its IVION sites. Tijori data comes from the Time Tracking read
// (fetched once per page visit).

type IvSum = { site: string; live: string; panoramas: number; storage: string; processing: number; uploading: number; ready: number; toDownload: number; toAlign: number };

let cache: Promise<ProjectView[]> | null = null;
function tijoriProjects() {
  if (!cache)
    cache = authFetch("/api/timetracking")
      .then(async (r) => (r && r.ok ? ((await r.json()).projects as ProjectView[]) : []))
      .catch(() => {
        cache = null;
        return [];
      });
  return cache;
}

const SHEET: Record<string, string> = { pc: "PC alignment", arch: "Architecture", mep: "MEP", dwg: "DWG", pdf: "PDF", qc: "QC" };
const TEAM: Record<string, [string, "green" | "neutral" | "amber"]> = {
  active: ["Team active in Teams", "green"],
  archived: ["Team archived in Teams", "neutral"],
  none: ["No team in Teams yet", "amber"],
  unknown: ["Teams not checked yet", "neutral"],
};

export default function ProjectDetails({
  no,
  fallback,
  ivion,
  onClose,
}: {
  no: string | null;
  fallback?: { project_name?: string; client?: string; data_status?: string; created_at?: string };
  ivion?: IvSum[];
  onClose: () => void;
}) {
  const [p, setP] = useState<ProjectView | null | undefined>(undefined);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (!no) return;
    let alive = true;
    tijoriProjects().then((list) => alive && setP(list.find((x) => x.no === no) || null));
    const key = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", key);
    return () => {
      alive = false;
      setP(undefined);
      window.removeEventListener("keydown", key);
    };
  }, [no]);

  if (!no) return null;
  const loading = p === undefined;
  const sheets = (p?.sheets || []).filter((s) => s.state !== "absent");

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`Project ${no}`}>
      <button type="button" aria-label="Close" onClick={onClose} className="pd-fade absolute inset-0 bg-black/50" />
      <aside className="pd-slide relative flex h-full w-full max-w-[560px] flex-col border-l border-[var(--border)] bg-[var(--surface)] shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <div className="min-w-0">
            <p className="num text-xs text-[var(--faint)]">#{no}</p>
            <h2 className="mt-0.5 text-lg font-semibold leading-snug [overflow-wrap:anywhere]">{p?.name || fallback?.project_name || "Project"}</h2>
            <p className="mt-0.5 text-sm text-[var(--muted)]">{p?.client || fallback?.client || ""}</p>
            <ProjectLinks no={no} className="mt-2" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {p?.status && <Pill tone="blue">{p.status}</Pill>}
              {p?.projectStatus && p.projectStatus !== p.status && <Pill tone="neutral">Projects page: {p.projectStatus}</Pill>}
              {fallback?.data_status && <Pill tone="neutral">Data: {fallback.data_status}</Pill>}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]">
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
          {loading ? (
            <div className="space-y-3" aria-busy="true">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-20 animate-pulse rounded-lg bg-[var(--surface-2)]" />
              ))}
            </div>
          ) : !p ? (
            <p className="rounded-lg border border-[var(--border)] p-4 text-[var(--muted)]">
              This project is not in the Tijori read yet. SyncHub reads Tijori regularly; it shows here after the next read.
            </p>
          ) : (
            <>
              <Block title="From Tijori">
                <Facts
                  rows={[
                    ["Category", p.category],
                    ["Added", p.added],
                    ["Target", p.target],
                    ["Delivered", p.deliveredOn],
                    ["Approx. area", p.tijoriArea],
                    ["Platforms", p.platforms?.join(", ")],
                  ]}
                />
                {p.deliverables && p.deliverables.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1.5 text-xs text-[var(--faint)]">Deliverables</p>
                    <div className="flex flex-wrap gap-1.5">
                      {p.deliverables.map((d) => (
                        <span key={d} className="rounded-md border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--muted)]">
                          {d}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {p.deliverablesNotes && p.deliverablesNotes !== "—" && (
                  <div className="mt-3">
                    <p className="mb-1 text-xs text-[var(--faint)]">Notes</p>
                    <p className="whitespace-pre-line text-xs leading-relaxed text-[var(--muted)]">{p.deliverablesNotes}</p>
                  </div>
                )}
              </Block>

              <Block title="People">
                <Facts
                  rows={[
                    ["Arch manager", p.team.arch],
                    ["MEP manager", p.team.mep],
                    ["QC manager", p.team.qc],
                    ["US project manager", p.team.pm],
                  ]}
                  empty="No people set in Tijori."
                />
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Pill tone={TEAM[p.teamState]?.[1] || "neutral"}>{TEAM[p.teamState]?.[0] || p.teamState}</Pill>
                  {p.teamName && <span className="truncate text-xs text-[var(--muted)]">{p.teamName}</span>}
                </div>
              </Block>

              <Block title="Time Tracker" href={`/time-tracking?project=${encodeURIComponent(p.no)}`}>
                {p.tracker ? (
                  <>
                    <Facts
                      rows={[
                        ["File", p.tracker.file],
                        ["Last saved", p.tracker.modified ? new Date(p.tracker.modified).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : undefined],
                        ["Saved by", p.tracker.modifiedBy],
                        ["Area SF", p.tracker.areaSf ? p.tracker.areaSf.toLocaleString("en-US") : undefined],
                        ["Total hours", p.totalHours ? `${Math.round(p.totalHours * 10) / 10} h` : "0 h"],
                      ]}
                    />
                    {sheets.length > 0 && (
                      <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {sheets.map((s) => (
                          <li
                            key={s.key}
                            className={`rounded-md border px-2.5 py-1.5 text-xs ${s.state === "ok" ? "border-[var(--green)]/40" : s.state === "miss" ? "border-[var(--red)]/40" : "border-[var(--border)]"}`}
                          >
                            <span className="block text-[var(--muted)]">{SHEET[s.key] || s.key}</span>
                            <span className={`num ${s.state === "ok" ? "text-[var(--green)]" : s.state === "miss" ? "text-[var(--red)]" : "text-[var(--faint)]"}`}>
                              {s.state === "na" ? "not needed" : s.state === "miss" ? "empty" : `${Math.round(s.hours * 10) / 10} h`}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {p.issues.length > 0 && (
                      <ul className="mt-3 space-y-1 text-xs text-[var(--amber)]">
                        {p.issues.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : (
                  <p className="text-[var(--muted)]">{p.evaluated ? "No Time Tracker found in Teams." : "No tracker yet: it is expected once production starts."}</p>
                )}
              </Block>

              <Block title="IVION" href={`/ivion?project=${encodeURIComponent(no)}`}>
                {!ivion || !ivion.length ? (
                  <p className="text-[var(--muted)]">No IVION site is linked to this project. Link one from the IVION page if it has one.</p>
                ) : (
                  <ul className="space-y-2.5">
                    {ivion.map((x) => (
                      <li key={x.site}>
                        <Link href={`/ivion?site=${encodeURIComponent(x.site)}`} className="flex items-center justify-between gap-2 hover:text-[var(--accent)]">
                          <span className="truncate">{x.site}</span>
                          {x.live === "live" ? <Pill tone="green">Live</Pill> : x.live === "unloaded" ? <Pill tone="amber">Unloaded</Pill> : <Pill tone="neutral">{x.live === "empty" ? "Empty" : "On IVION"}</Pill>}
                        </Link>
                        <p className="text-xs text-[var(--muted)]">
                          {x.live === "live" ? `${x.panoramas.toLocaleString("en-US")} panoramas · ${x.storage}` : x.storage ? `${x.storage} stored` : ""}
                          {[x.processing && `${x.processing} processing`, x.ready && `${x.ready} ready for processing`, x.toDownload && `${x.toDownload} to download & align`, x.toAlign && `${x.toAlign} to align`]
                            .filter(Boolean)
                            .map((t) => ` · ${t}`)
                            .join("")}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Block>
            </>
          )}
        </div>
      </aside>
      <style>{`.pd-fade{animation:pdfade .2s ease-out both}.pd-slide{animation:pdslide .28s cubic-bezier(.2,.8,.2,1) both}@keyframes pdfade{from{opacity:0}}@keyframes pdslide{from{transform:translateX(24px);opacity:.4}}@media (prefers-reduced-motion: reduce){.pd-fade,.pd-slide{animation:none}}`}</style>
    </div>
  );
}

function Block({ title, href, children }: { title: string; href?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/30 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-[var(--text)]">{title}</h3>
        {href && (
          <Link href={href} className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--accent)]">
            Open <ExternalLink size={12} />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function Facts({ rows, empty }: { rows: [string, string | undefined | null][]; empty?: string }) {
  const shown = rows.filter(([, v]) => v);
  if (!shown.length) return <p className="text-[var(--faint)]">{empty || "Nothing recorded in Tijori."}</p>;
  return (
    <dl className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
      {shown.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-xs text-[var(--faint)]">{k}</dt>
          <dd className="text-sm [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
