"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check as CheckIcon, Clock, FileText } from "lucide-react";
import { PageShell, Panel, EmptyState } from "@/components/ui/Page";
import Pill from "@/components/ui/Pill";
import { authFetch } from "@/lib/auth-fetch";
import { CHECKS } from "@/lib/todo-types";
import { STAGES } from "@/lib/pipeline-types";
import type { ProjectPage } from "@/lib/project-view";
import { StageBlocks, STAGE_LEGEND } from "@/components/StageBlocks";
import { BOARD_STAGES, waitingLink } from "@/lib/board-types";
import { ProjectLinks } from "@/components/ui/ProjectFocus";
import ProjectText from "@/components/ProjectText";

const SHEET: Record<string, string> = { pc: "PC Align", arch: "Arch", mep: "MEP", dwg: "DWG", pdf: "PDF", qc: "QC" };
const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const stageLabel = (k?: string) => STAGES.find((s) => s.key === k)?.label;
const fmtDate = (iso?: string) => (iso ? new Date(iso.length === 10 ? iso + "T00:00:00" : iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
const momDay = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

// Everything about one project on one page: Tijori, scope, checks, pipeline,
// IVION, Teams and the MOMs that mention it.
export default function ProjectViewPage({ params }: { params: Promise<{ no: string }> }) {
  const { no } = use(params);
  const [data, setData] = useState<ProjectPage | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await authFetch(`/api/project/${encodeURIComponent(no)}`).catch(() => null);
    if (!res) return;
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setError(j.error || `Could not load project ${no}`);
      return;
    }
    setData(await res.json());
    setError("");
  }, [no]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  const p = data?.project;
  const pi = data?.pipeline;

  return (
    <PageShell
      title={p ? `${p.no} ${p.name || ""}` : `Project ${no}`}
      subtitle={p ? [p.client, p.category].filter(Boolean).join(" · ") || undefined : undefined}
      action={
        data?.parent ? (
          <Link href={`/project/${encodeURIComponent(data.parent.no)}`} className="text-sm text-[var(--muted)] hover:text-[var(--text)]">
            Part of {data.parent.no} {data.parent.name}
          </Link>
        ) : undefined
      }
    >
      {error && <EmptyState title={error}>Check the number, or search for the project in the top bar.</EmptyState>}
      {!data && !error && <p className="text-sm text-[var(--muted)]">Loading…</p>}
      {data && p && (
        <>
          {/* Where it is now */}
          <div className="mb-5 flex flex-wrap items-center gap-2.5">
            {p.status && <Pill tone="blue">{p.status}</Pill>}
            {pi && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs">
                <Clock size={12} className="text-[var(--muted)]" />
                {stageLabel(pi.stage)} · {pi.firstSeen ? "≥ " : ""}
                {pi.days} day{pi.days === 1 ? "" : "s"}
              </span>
            )}
            {pi?.risk && pi.risk.level !== "ok" && (
              <span className={`text-sm ${pi.risk.level === "overdue" ? "text-[var(--red)]" : "text-[var(--amber)]"}`}>{pi.risk.why}</span>
            )}
          </div>

          <ProjectLinks no={p.no} here="project" className="mb-4" />

          {/* Stages (Oversight Board) and what the project is waiting for */}
          {data.board && (
            <Panel className="mb-5 overflow-hidden">
              <Head title="Stages" link={{ href: `/board?project=${encodeURIComponent(p.no)}`, label: "Open on the Board" }} />
              <div className="px-4">
                <div className="mb-1 hidden grid-cols-6 gap-[3px] px-[3px] text-center text-[11px] text-[var(--faint)] md:grid">
                  {BOARD_STAGES.map((st) => (
                    <span key={st.key} className="truncate" title={st.label}>
                      {st.short}
                    </span>
                  ))}
                </div>
                <StageBlocks cells={data.board.cells} />
                <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--muted)]">
                  {(["done", "partial", "current", "todo", "na"] as const).map((k) => (
                    <span key={k} className="inline-flex items-center gap-1.5">
                      <span className="h-[9px] w-[15px] rounded-[2px]" style={STAGE_LEGEND[k]} />
                      {k === "done" ? "Done" : k === "partial" ? "Partly" : k === "current" ? "Now" : k === "todo" ? "Not yet" : "Not needed"}
                    </span>
                  ))}
                </p>
              </div>
              {data.board.newData && (
                <p className="mx-4 mt-3 rounded-md bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
                  New data: {data.board.newData.count} of {data.board.newData.total} datasets
                  {data.board.newData.since ? ` since ${fmtDate(data.board.newData.since)}` : ""}. The project is back at{" "}
                  {BOARD_STAGES.find((x) => x.key === data.board!.newData!.at)?.label}.
                </p>
              )}
              <div className="mt-3 border-t border-[var(--border)] px-4 py-3">
                <h3 className="text-xs font-medium text-[var(--muted)]">Waiting for</h3>
                {data.board.waiting.length ? (
                  <ul className="mt-1.5 space-y-1 text-sm">
                    {data.board.waiting.map((w) => {
                      const go = waitingLink(p.no, w);
                      return (
                        <li key={w} className="flex gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: /overdue|failed|archived/i.test(w) ? "var(--red)" : "var(--amber)" }} />
                          <span className="min-w-0">
                            {w}
                            {go && (
                              <Link href={go.href} className="ml-1.5 whitespace-nowrap text-xs text-[var(--accent)] hover:underline">
                                {go.label} →
                              </Link>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-[var(--muted)]">Nothing is holding it.</p>
                )}
              </div>
            </Panel>
          )}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
            <div className="space-y-5">
              {/* Checks */}
              <Panel className="overflow-hidden">
                <Head title="Checks" link={{ href: `/todo?tab=checks&project=${encodeURIComponent(p.no)}`, label: "Tick on the To-do page" }} />
                {data.checks ? (
                  <div className="grid gap-px bg-[var(--border)] sm:grid-cols-2">
                    {CHECKS.map((c) => {
                      const ck = data.checks!.checks[c.key];
                      const done = ck.state === "done";
                      return (
                        <div key={c.key} className="flex items-start gap-3 bg-[var(--surface)] px-4 py-3">
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${done ? "border-[var(--green)] bg-[var(--green)] text-[#0B1017]" : "border-[var(--border-strong)]"}`}
                          >
                            {done && <CheckIcon size={13} strokeWidth={3} />}
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm">{c.label}</div>
                            <div className={`text-xs [overflow-wrap:anywhere] ${done ? "text-[var(--muted)]" : "text-[var(--amber)]"}`}>
                              {done && !ck.auto ? `By ${ck.by}${ck.at ? `, ${fmtDate(ck.at)}` : ""}` : ck.why}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="px-4 pb-4 text-sm text-[var(--muted)]">Not on the Production Tracker&apos;s Active list, so it has no checks.</p>
                )}
              </Panel>

              {/* IVION */}
              <Panel className="overflow-hidden">
                <Head title="IVION" count={data.sites.length} link={{ href: `/ivion?project=${encodeURIComponent(p.no)}`, label: "Open on the IVION page" }} />
                {data.sites.length === 0 ? (
                  <p className="px-4 pb-4 text-sm text-[var(--muted)]">No IVION site linked to this project.</p>
                ) : (
                  data.sites.map((s) => {
                    const waiting = [
                      s.uploading && `${s.uploading} uploading`,
                      s.ready && `${s.ready} waiting to process`,
                      s.processing && `${s.processing} processing`,
                      s.toDownload && `${s.toDownload} processed, not added`,
                      s.toAlign && `${s.toAlign} not in the bundle`,
                    ].filter(Boolean);
                    return (
                      <div key={s.site} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--border)] px-4 py-2.5">
                        <div className="min-w-0 flex-1 text-sm">
                          <Link href={`/ivion?site=${encodeURIComponent(s.site)}`} className="hover:text-[var(--accent)] hover:underline">
                            {s.site}
                          </Link>
                          {s.no !== p.no && <span className="num ml-2 text-xs text-[var(--faint)]">{s.no}</span>}
                        </div>
                        <Pill tone={s.live === "live" ? "green" : s.live === "unloaded" ? "amber" : "neutral"}>
                          {s.live === "live" ? `Live · ${nf.format(s.panoramas)} panos` : s.live === "unloaded" ? "Unloaded" : s.live === "empty" ? "Empty" : "Unknown"}
                        </Pill>
                        <div className="w-full text-xs text-[var(--muted)] sm:w-auto">{waiting.length ? waiting.join(" · ") : "Nothing waiting"}</div>
                      </div>
                    );
                  })
                )}
              </Panel>

              {/* Project drives (Data page) */}
              <Panel className="overflow-hidden">
                <Head title="Project drives" link={{ href: `/data?project=${encodeURIComponent(p.no)}`, label: "Open on the Data page" }} />
                {!data.data ? (
                  <p className="px-4 pb-4 text-sm text-[var(--muted)]">Not on the Data page (only active projects are).</p>
                ) : (
                  <>
                    <Facts
                      rows={[
                        ["Folder", data.data.folders.length ? data.data.folders.join(" · ") : "No project folder found"],
                        ["Point-cloud files", data.data.files ? `${data.data.files}${data.data.latestFile ? `, newest ${fmtDate(data.data.latestFile)}` : ""}` : "None"],
                        ["IVION data", data.data.missing.length ? `${data.data.missing.length} processed ${data.data.missing.length === 1 ? "dataset" : "datasets"} not on the drives` : data.data.state === "ok" ? "All on the drives" : undefined],
                      ]}
                    />
                    {data.data.missing.length > 0 && (
                      <ul className="border-t border-[var(--border)] px-4 py-2.5 text-xs">
                        {data.data.missing.slice(0, 6).map((m) => (
                          <li key={m.name} className="flex justify-between gap-3 py-0.5">
                            <span className="truncate" title={m.name}>
                              {m.name}
                            </span>
                            <span className="num shrink-0 text-[var(--faint)]">processed {fmtDate(m.processedAt || undefined)}</span>
                          </li>
                        ))}
                        {data.data.missing.length > 6 && <li className="pt-1 text-[var(--faint)]">and {data.data.missing.length - 6} more</li>}
                      </ul>
                    )}
                  </>
                )}
              </Panel>

              {/* Sub-projects */}
              {data.subs.length > 0 && (
                <Panel className="overflow-hidden">
                  <Head title="Sub-projects" count={data.subs.length} />
                  {data.subs.map((s) => (
                    <Link
                      key={s.no}
                      href={`/project/${encodeURIComponent(s.no)}`}
                      className="flex items-center gap-3 border-t border-[var(--border)] px-4 py-2.5 text-sm hover:bg-[var(--surface-2)]"
                    >
                      <span className="num w-16 shrink-0 text-[var(--muted)]">{s.no}</span>
                      <span className="min-w-0 flex-1 truncate">{s.name}</span>
                      {s.stage && <span className="hidden text-xs text-[var(--muted)] sm:inline">{stageLabel(s.stage)}</span>}
                    </Link>
                  ))}
                </Panel>
              )}

              {/* MOMs */}
              <Panel className="overflow-hidden">
                <Head title="In the MOMs" count={data.moms.length} link={{ href: "/mom", label: "MOM page" }} />
                {data.moms.length === 0 ? (
                  <p className="px-4 pb-4 text-sm text-[var(--muted)]">No MOM mentions this project.</p>
                ) : (
                  data.moms.map((m) => (
                    <div key={m.date} className="border-t border-[var(--border)] px-4 py-3">
                      <div className="flex items-center gap-2 text-sm">
                        <FileText size={14} className="text-[var(--muted)]" />
                        <span>{momDay(m.date)}</span>
                        {m.orgUrl ? (
                          <a href={m.orgUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[var(--accent)] hover:underline">
                            {m.fileName} <ArrowUpRight size={12} />
                          </a>
                        ) : (
                          <span className="text-[var(--muted)]">{m.fileName}</span>
                        )}
                      </div>
                      <ul className="mt-1.5 space-y-1 pl-6 text-xs text-[var(--muted)]">
                        {m.lines.map((l, i) => (
                          <li key={i} className="[overflow-wrap:anywhere]">
                            <ProjectText text={l} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))
                )}
              </Panel>
            </div>

            <div className="space-y-5">
              {/* Tijori */}
              <Panel className="overflow-hidden">
                <Head title="Tijori" />
                <Facts
                  rows={[
                    ["Status", p.status || p.projectStatus],
                    ["Added", p.added],
                    ["Target", p.target],
                    ["Delivered", p.deliveredOn],
                    ["PM", p.team?.pm],
                    ["Arch manager", p.team?.arch],
                    ["MEP manager", p.team?.mep],
                    ["QC", p.team?.qc],
                    ["Deliverables", p.deliverables?.join(", ")],
                  ]}
                />
              </Panel>

              {/* Scope */}
              <Panel className="overflow-hidden">
                <Head title="Scope and hours" />
                <Facts
                  rows={[
                    ["Arch EMD", data.scope.archEmd],
                    ["MEP EMD", data.scope.mepEmd],
                    ["Tier", data.scope.tier],
                    ["Area SF", data.scope.areaSf ? nf.format(data.scope.areaSf) : data.scope.areaText ? `~${data.scope.areaText} (Tijori)` : undefined],
                    ["Man-hours", data.scope.hours ? nf.format(data.scope.hours) : undefined],
                  ]}
                />
                {p.sheets.some((s) => s.hours > 0) && (
                  <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[var(--border)] px-4 py-2.5 text-xs text-[var(--muted)]">
                    {p.sheets
                      .filter((s) => s.hours > 0)
                      .map((s) => (
                        <span key={s.key}>
                          {SHEET[s.key] || s.key} <span className="num text-[var(--text)]">{nf.format(s.hours)}</span>
                        </span>
                      ))}
                  </div>
                )}
              </Panel>

              {/* Teams */}
              <Panel className="overflow-hidden">
                <Head title="Teams" link={{ href: `/time-tracking?project=${encodeURIComponent(p.no)}`, label: "Time Tracking" }} />
                <Facts
                  rows={[
                    ["Team", p.teamName || (p.teamState === "none" ? "No team yet" : p.teamState === "archived" ? "Archived" : undefined)],
                    [
                      "Time Tracker",
                      p.tracker ? (
                        <a key="t" href={`${p.tracker.path}${p.tracker.path.includes("?") ? "&" : "?"}web=1`} target="_blank" rel="noreferrer" className="text-[var(--accent)] hover:underline">
                          {p.tracker.file || "Open"}
                        </a>
                      ) : (
                        "Not found"
                      ),
                    ],
                    ["Last updated", p.tracker?.modified ? `${fmtDate(p.tracker.modified)}${p.tracker.modifiedBy ? ` by ${p.tracker.modifiedBy}` : ""}` : undefined],
                  ]}
                />
                {p.issues.length > 0 && (
                  <ul className="space-y-0.5 border-t border-[var(--border)] px-4 py-2.5 text-xs text-[var(--amber)]">
                    {p.issues.slice(0, 5).map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                )}
                {data.teamJobs.map((j) => (
                  <div key={j.id} className="border-t border-[var(--border)] px-4 py-2.5 text-xs">
                    <div className="text-[var(--muted)]">
                      Team request: <span className="text-[var(--text)]">{j.status === "done" ? "done" : j.status === "failed" ? "stopped" : "running"}</span>, {fmtDate(j.updatedAt)}
                    </div>
                    {j.failed.slice(0, 3).map((f) => (
                      <div key={f} className="mt-0.5 text-[var(--amber)] [overflow-wrap:anywhere]">
                        {f}
                      </div>
                    ))}
                  </div>
                ))}
              </Panel>
            </div>
          </div>
        </>
      )}
    </PageShell>
  );
}

function Head({ title, count, link }: { title: string; count?: number; link?: { href: string; label: string } }) {
  return (
    <div className="flex items-center justify-between px-4 py-3">
      <h2 className="text-sm font-semibold">
        {title}
        {count !== undefined && <span className="num ml-2 font-normal text-[var(--muted)]">{count}</span>}
      </h2>
      {link && (
        <Link href={link.href} className="text-xs text-[var(--muted)] hover:text-[var(--text)]">
          {link.label}
        </Link>
      )}
    </div>
  );
}

function Facts({ rows }: { rows: [string, React.ReactNode | undefined][] }) {
  const shown = rows.filter(([, v]) => v !== undefined && v !== null && v !== "");
  if (!shown.length) return <p className="px-4 pb-4 text-sm text-[var(--muted)]">Nothing read yet.</p>;
  return (
    <dl className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
      {shown.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4 px-4 py-2 text-sm">
          <dt className="shrink-0 text-[var(--muted)]">{k}</dt>
          <dd className="min-w-0 text-right [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
