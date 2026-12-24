"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSnapshot, useSnapshotUpdates } from "@/lib/use-snapshot";
import Link from "next/link";
import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import Pill from "@/components/ui/Pill";
import { Panel, EmptyState } from "@/components/ui/Page";
import { Chip, ChipRow, SearchBox } from "@/components/ui/Controls";
import { authFetch } from "@/lib/auth-fetch";
import SortSelect from "@/components/ui/SortSelect";
import { compareNo, dayMs, sortProjects, type ProjectSort } from "@/lib/sort-projects";
import { scanAllDrives, useDriveFolders } from "@/components/data/DriveFolders";
import ProjectFocus, { ProjectLinks, inProject, useProjectParam } from "@/components/ui/ProjectFocus";

// Every active project: IVION's processed data, what is on the project drives
// (T: and archives), and your Revit check (aligned, version 2022–2027).

type Check = { aligned?: boolean; revit?: string; at?: string };
type Missing = { name: string; processedAt: string | null; recordedAt: string | null };
type DriveState = "missing" | "ok" | "noFolder" | "noIvion" | "notScanned";
type Unit = { key: string; label: string; ivionSites: string[]; driveSite: string | null; processed: number; latestProcessed: string | null; files: number; latestFile: string | null; missing: Missing[]; state: DriveState; check: Check };
type Project = { no: string; name: string; client: string; status: string; added: string; folders: string[]; unit: Unit; sites: Unit[] };
type Data = { drives: { id: string; label: string; at: string; projects: number }[]; revitVersions: string[]; projects: Project[] };

const DRIVE: Record<DriveState, { label: (u: Unit) => string; tone: "amber" | "green" | "red" | "neutral" | "blue" }> = {
  missing: { label: (u) => `${u.missing.length} new on IVION, not on the drive`, tone: "amber" },
  noFolder: { label: () => "Not on the drives yet", tone: "red" },
  ok: { label: () => "Drive up to date", tone: "green" },
  noIvion: { label: () => "No IVION data", tone: "neutral" },
  notScanned: { label: () => "Drives not read yet", tone: "blue" },
};

const when = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString("en-US", { month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit" });
};
const mainNo = (no: string) => no.split(/[-.]/)[0];
const aligned = (p: Project) => (p.sites.length ? p.sites.every((u) => u.check.aligned) : !!p.unit.check.aligned);
const statusTone = (s: string) => (/production/i.test(s) ? "blue" : /awaiting/i.test(s) ? "amber" : /overdue/i.test(s) ? "red" : "neutral");
type Show = "all" | "production" | "awaiting" | "missing" | "notAligned";

export default function DataOverview() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState<Show>("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<ProjectSort>("attention");
  // ?project=804: that project only, opened.
  const [project, clearProject] = useProjectParam();
  const [open, setOpen] = useState<string | null>(() => (project ? `g:${project.split("-")[0]}` : null));
  const [open2, setOpen2] = useState<string | null>(() => (project.includes("-") ? project : null)); // a sub-project opened inside its main project
  const [scanning, setScanning] = useState<string | null>(null);
  const { folders } = useDriveFolders();
  const tried = useRef(false);

  const load = useCallback(async () => {
    try {
      const d = await getSnapshot<Data>("data", "/api/data-overview");
      if (!d) return;
      setData(d);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load");
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  // Reloaded when its saved result is updated (no timers).
  useSnapshotUpdates(["data"], load);

  // The drives are read only when SyncHub asks (names and dates only).
  // ?readDrives=1: opened by SyncHub (a "Read project drives" from the phone,
  // or its 10:00 / 17:00 run): read now, then tell SyncHub it is done.
  useEffect(() => {
    const forced = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("readDrives") === "1";
    const done = (ok: boolean, n: number) => {
      if (forced) window.postMessage({ source: "bimstream-dashboard", type: "drive-scan-done", ok, n }, window.location.origin);
    };
    if (tried.current) return;
    if (!folders.some((f) => f.access === "granted")) {
      // The folder list loads first; with none readable SyncHub is told so.
      if (forced && folders.length) {
        tried.current = true;
        done(false, 0);
      }
      return;
    }
    // Only when SyncHub asks (10:00 and 17:00, or "Read project drives"):
    // opening the page does not read the drives again.
    if (!forced) return;
    tried.current = true;
    const t = setTimeout(async () => {
      setScanning("Reading the project drives");
      let n = 0;
      try {
        n = await scanAllDrives((s) => setScanning(s));
        if (n) await load();
      } catch {
        // shown as "not read" on the drives line
      } finally {
        setScanning(null);
        done(n > 0, n);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [folders, load]);

  async function saveCheck(no: string, site: string, patch: Check) {
    setData((d) =>
      d
        ? {
            ...d,
            projects: d.projects.map((p) =>
              p.no !== no ? p : site ? { ...p, sites: p.sites.map((u) => (u.key === site ? { ...u, check: { ...u.check, ...patch } } : u)) } : { ...p, unit: { ...p.unit, check: { ...p.unit.check, ...patch } } }
            ),
          }
        : d
    );
    await authFetch("/api/data-checks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ no, site: site || undefined, ...patch }) }).catch(() => null);
  }

  const projects = useMemo(() => data?.projects || [], [data]);
  // Sub-projects (769-21, 459-1, 591.1) go under their main project number.
  const groups = useMemo(() => {
    const m = new Map<string, { main: string; head: Project | null; subs: Project[] }>();
    for (const p of projects) {
      const main = mainNo(p.no);
      const g = m.get(main) || { main, head: null, subs: [] };
      if (p.no === main) g.head = p;
      else g.subs.push(p);
      m.set(main, g);
    }
    for (const g of m.values()) g.subs.sort((a, b) => a.no.localeCompare(b.no, undefined, { numeric: true }));
    return [...m.values()];
  }, [projects]);
  const fits = useCallback((p: Project, f: Show) => {
    if (f === "production") return /production/i.test(p.status);
    if (f === "awaiting") return /awaiting/i.test(p.status);
    if (f === "missing") return p.unit.state === "missing" || p.unit.state === "noFolder";
    if (f === "notAligned") return p.unit.processed > 0 && !aligned(p);
    return true;
  }, []);
  const members = (g: { head: Project | null; subs: Project[] }) => [...(g.head ? [g.head] : []), ...g.subs];
  const counts = useMemo(() => {
    const c = (f: Show) => groups.filter((g) => members(g).some((p) => fits(p, f))).length;
    return { all: groups.length, production: c("production"), awaiting: c("awaiting"), missing: c("missing"), notAligned: c("notAligned") };
  }, [groups, fits]);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const hit = (p: Project) => !t || [p.no, p.name, p.client, ...p.folders, ...p.unit.ivionSites].some((x) => x && x.toLowerCase().includes(t));
    const rank = (p: Project) => (p.unit.state === "missing" ? 0 : p.unit.state === "noFolder" ? 1 : /production/i.test(p.status) ? 2 : /awaiting/i.test(p.status) ? 3 : 4);
    const base = groups
      .map((g) => {
        const all = members(g);
        // Search: the main number or any sub-project; filters: the sub-projects that fit.
        const groupHit = all.some(hit);
        const subs = g.subs.filter((p) => fits(p, show) && (hit(p) || (!!g.head && hit(g.head))));
        const headFits = !!g.head && fits(g.head, show) && groupHit;
        return { ...g, shownSubs: subs, visible: groupHit && (headFits || subs.length > 0), rank: Math.min(...all.map(rank)), latest: all.map((p) => p.unit.latestProcessed || "").sort().pop() || "" };
      })
      .filter((g) => g.visible && inProject(project, g.main, members(g).map((p) => p.no)))
      .sort((a, b) => a.rank - b.rank || b.latest.localeCompare(a.latest) || b.main.localeCompare(a.main, undefined, { numeric: true }));
    // Newest added: the newest Tijori "Added on" in the group.
    const sorted = sortProjects(base, sort, (g) => g.main, (g) => Math.max(0, ...members(g).map((p) => dayMs(p.added))));
    return sort === "numDesc" ? sorted.map((g) => ({ ...g, shownSubs: [...g.shownSubs].sort((a, b) => compareNo(b.no, a.no)) })) : sorted;
  }, [groups, show, q, fits, sort, project]);

  const versions = data?.revitVersions || ["2022", "2023", "2024", "2025", "2026", "2027"];
  const drivesLine = data?.drives.length
    ? data.drives.map((d) => `${d.label} read ${when(d.at)}`).join(" · ")
    : "No project drive read yet: add T: on the SyncHub page.";

  return (
    <Panel className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-3">
        <div>
          <h2 className="text-sm font-semibold">Projects: IVION → project drives → Revit</h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[var(--faint)]">
            {scanning ? (
              <span className="inline-flex items-center gap-1 text-[var(--accent)]">
                <RefreshCw size={12} className="animate-spin" /> {scanning}
              </span>
            ) : (
              <span>{drivesLine}</span>
            )}
            <Link href="/synchub" className="text-[var(--accent)] hover:underline">
              Project drives
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox value={q} onChange={setQ} placeholder="Project number, name, client, folder" className="md:w-72" />
          <SortSelect value={sort} onChange={setSort} />
        </div>
      </div>
      <div className="px-4 pb-3">
        <ChipRow>
          <Chip active={show === "all"} onClick={() => setShow("all")} count={counts.all}>
            All active
          </Chip>
          <Chip active={show === "production"} onClick={() => setShow("production")} count={counts.production}>
            In Production
          </Chip>
          <Chip active={show === "awaiting"} onClick={() => setShow("awaiting")} count={counts.awaiting}>
            Awaiting Data
          </Chip>
          <Chip active={show === "missing"} onClick={() => setShow("missing")} count={counts.missing}>
            New on IVION, not on the drive
          </Chip>
          <Chip active={show === "notAligned"} onClick={() => setShow("notAligned")} count={counts.notAligned}>
            Revit not aligned
          </Chip>
        </ChipRow>
      </div>
      {error && <p className="px-4 pb-3 text-sm text-[var(--red)]">{error}</p>}
      <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1.3fr)] gap-3 border-y border-[var(--border)] bg-[var(--surface-2)] px-4 py-2 text-[11px] font-medium text-[var(--faint)] md:grid">
        <span>Project</span>
        <span>IVION · processed</span>
        <span>Project drives</span>
        <span>Revit</span>
      </div>
      {project && (
        <div className="px-4">
          <ProjectFocus no={project} onClear={clearProject} count={data ? list.length : undefined} />
        </div>
      )}
      <div className="divide-y divide-[var(--border)] border-t border-[var(--border)] md:border-t-0">
        {!data && !error ? (
          <p className="px-4 py-6 text-sm text-[var(--faint)]">Loading…</p>
        ) : list.length ? (
          list.map((g) =>
            !g.subs.length && g.head ? (
              <ProjectRow key={g.main} p={g.head} isOpen={open === g.head.no || open === `g:${g.main}`} onToggle={() => setOpen(open === g.head!.no ? null : g.head!.no)} versions={versions} drivesRead={!!data?.drives.length} saveCheck={saveCheck} />
            ) : (
              <GroupRow
                key={g.main}
                main={g.main}
                head={g.head}
                subs={g.subs}
                shown={g.shownSubs}
                isOpen={open === `g:${g.main}`}
                onToggle={() => setOpen(open === `g:${g.main}` ? null : `g:${g.main}`)}
                openSub={open2}
                setOpenSub={setOpen2}
                versions={versions}
                drivesRead={!!data?.drives.length}
                saveCheck={saveCheck}
              />
            )
          )
        ) : (
          <EmptyState title="No project here">Change the filter or search.</EmptyState>
        )}
      </div>
    </Panel>
  );
}

// One project: its row (IVION, drives, Revit) and, opened, its sites and the
// datasets missing from the drives. `sub`: shown inside its main project.
function ProjectRow({ p, isOpen, onToggle, versions, drivesRead, saveCheck, sub }: { p: Project; isOpen: boolean; onToggle: () => void; versions: string[]; drivesRead: boolean; saveCheck: (no: string, site: string, c: Check) => void; sub?: boolean }) {
            const portfolio = p.sites.length > 0;
            return (
              <div key={p.no} className={sub ? "border-t border-[var(--border)] first:border-t-0" : undefined}>
                <div className="grid gap-2 px-4 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1.3fr)] md:gap-3">
                  <button type="button" onClick={() => onToggle()} aria-expanded={isOpen} className="flex min-w-0 items-start gap-1.5 text-left">
                    {isOpen ? <ChevronDown size={15} className="mt-0.5 shrink-0 text-[var(--faint)]" /> : <ChevronRight size={15} className="mt-0.5 shrink-0 text-[var(--faint)]" />}
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <span className="num text-sm font-semibold text-[var(--accent)]">P{p.no}</span>
                        <span className="text-sm font-medium">{p.name}</span>
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                        {p.client}
                        {p.status && <Pill tone={statusTone(p.status)}>{p.status}</Pill>}
                        {portfolio && <span className="text-[var(--faint)]">{p.sites.length} sites</span>}
                      </span>
                    </span>
                  </button>
                  <div className="text-xs">
                    <span className="text-[11px] text-[var(--faint)] md:hidden">IVION: </span>
                    {p.unit.processed ? (
                      <>
                        <span className="font-medium">{p.unit.processed} datasets</span>
                        <span className="block text-[var(--faint)]">latest {when(p.unit.latestProcessed)}</span>
                      </>
                    ) : (
                      <span className="text-[var(--faint)]">no processed data</span>
                    )}
                  </div>
                  <div className="text-xs">
                    <Pill tone={DRIVE[p.unit.state].tone}>{DRIVE[p.unit.state].label(p.unit)}</Pill>
                    <span className="mt-0.5 block text-[var(--faint)]">
                      {p.unit.files ? `${p.unit.files} point-cloud files · newest ${when(p.unit.latestFile)}` : p.folders.length ? "folder found, no point-cloud files" : drivesRead ? "no project folder found" : ""}
                    </span>
                  </div>
                  <div className="text-xs">
                    {portfolio ? (
                      <span className="text-[var(--muted)]">
                        {p.sites.filter((u) => u.check.aligned).length}/{p.sites.length} sites aligned
                        <span className="block text-[var(--faint)]">set per site below</span>
                      </span>
                    ) : (
                      <RevitCheck check={p.unit.check} versions={versions} onChange={(c) => saveCheck(p.no, "", c)} />
                    )}
                  </div>
                </div>
                {isOpen && (
                  <div className="border-t border-[var(--border)] bg-[var(--bg)]/40 px-4 pb-3">
                    <ProjectLinks no={p.no} here="data" className="pt-3" />
                    {p.folders.length > 0 && (
                      <p className="pt-3 text-xs text-[var(--faint)]">
                        Folder: {p.folders.join(" · ")}
                      </p>
                    )}
                    {portfolio && (
                      <>
                        <p className="pb-1 pt-3 text-xs font-semibold">Sites</p>
                        <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                          {p.sites.map((u) => (
                            <li key={u.key} className="grid gap-1 px-3 py-2 text-xs md:grid-cols-[minmax(0,1.9fr)_minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1.3fr)] md:gap-3">
                              <span className="min-w-0">
                                <span className="font-medium">{u.label}</span>
                                <span className="block truncate text-[var(--faint)]">{u.ivionSites.length ? `IVION: ${u.ivionSites.join(", ")}` : "not on IVION"}{u.driveSite ? "" : u.files ? " · checked against the whole project folder" : " · no drive folder matched"}</span>
                              </span>
                              <span>{u.processed ? `${u.processed} datasets · ${when(u.latestProcessed)}` : <span className="text-[var(--faint)]">—</span>}</span>
                              <span>
                                <Pill tone={DRIVE[u.state].tone}>{DRIVE[u.state].label(u)}</Pill>
                                {u.files ? <span className="block text-[var(--faint)]">newest file {when(u.latestFile)}</span> : null}
                              </span>
                              <RevitCheck check={u.check} versions={versions} onChange={(c) => saveCheck(p.no, u.key, c)} />
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    {p.unit.missing.length > 0 && (
                      <>
                        <p className="flex flex-wrap items-baseline justify-between gap-2 pb-1 pt-3 text-xs font-semibold">
                          On IVION, not found on the drives
                          <Link href={`/ivion?tab=dm&project=${encodeURIComponent(p.no)}`} className="font-normal text-[var(--accent)] hover:underline">
                            See them in IVION
                          </Link>
                        </p>
                        <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                          {p.unit.missing.map((m) => (
                            <li key={m.name} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-1.5 text-xs">
                              <span className="truncate font-medium" title={m.name}>{m.name}</span>
                              <span className="num text-[var(--faint)]">processed {when(m.processedAt)}</span>
                            </li>
                          ))}
                        </ul>
                        <p className="pt-1 text-[11px] text-[var(--faint)]">
                          Matched by the scan date in file names (e.g. 12.14.26), or a point-cloud file newer than the processing date.
                        </p>
                      </>
                    )}
                    {!portfolio && !p.unit.missing.length && <p className="pt-3 text-xs text-[var(--faint)]">Nothing on IVION missing from the drives.</p>}
                  </div>
                )}
              </div>
            );
}

// A main project number with its sub-projects (769 → 769-1, 769-21 …): one
// line with the totals; the sub-projects, each with its own checks, inside.
function GroupRow({ main, head, subs, shown, isOpen, onToggle, openSub, setOpenSub, versions, drivesRead, saveCheck }: { main: string; head: Project | null; subs: Project[]; shown: Project[]; isOpen: boolean; onToggle: () => void; openSub: string | null; setOpenSub: (v: string | null) => void; versions: string[]; drivesRead: boolean; saveCheck: (no: string, site: string, c: Check) => void }) {
  const all = [...(head ? [head] : []), ...subs];
  const name = head?.name || (subs.length === 1 ? subs[0].name : subs[0]?.client) || "";
  const processed = all.reduce((a, p) => a + p.unit.processed, 0);
  const latest = all.map((p) => p.unit.latestProcessed || "").sort().pop() || null;
  const missing = all.filter((p) => p.unit.state === "missing" || p.unit.state === "noFolder").length;
  const withData = all.filter((p) => p.unit.processed > 0);
  const alignedN = withData.filter(aligned).length;
  const prod = all.filter((p) => /production/i.test(p.status)).length;
  const awaiting = all.filter((p) => /awaiting/i.test(p.status)).length;
  const hiddenN = subs.length - shown.length;
  return (
    <div>
      <div className="grid gap-2 px-4 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1.3fr)] md:gap-3">
        <button type="button" onClick={onToggle} aria-expanded={isOpen} className="flex min-w-0 items-start gap-1.5 text-left">
          {isOpen ? <ChevronDown size={15} className="mt-0.5 shrink-0 text-[var(--faint)]" /> : <ChevronRight size={15} className="mt-0.5 shrink-0 text-[var(--faint)]" />}
          <span className="min-w-0">
            <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="num text-sm font-semibold text-[var(--accent)]">P{main}</span>
              <span className="text-sm font-medium">{name}</span>
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
              {head?.client || subs[0]?.client}
              <span className="text-[var(--faint)]">{subs.length} sub-project{subs.length === 1 ? "" : "s"}</span>
              {prod > 0 && <Pill tone="blue">{prod} In Production</Pill>}
              {awaiting > 0 && <Pill tone="amber">{awaiting} Awaiting Data</Pill>}
            </span>
          </span>
        </button>
        <div className="text-xs">
          <span className="text-[11px] text-[var(--faint)] md:hidden">IVION: </span>
          {processed ? (
            <>
              <span className="font-medium">{processed} datasets</span>
              <span className="block text-[var(--faint)]">latest {when(latest)}</span>
            </>
          ) : (
            <span className="text-[var(--faint)]">no processed data</span>
          )}
        </div>
        <div className="text-xs">
          {missing ? <Pill tone="amber">{missing} sub-project{missing === 1 ? "" : "s"} with data not on the drive</Pill> : drivesRead ? <Pill tone="green">Drive up to date</Pill> : <Pill tone="blue">Drives not read yet</Pill>}
        </div>
        <div className="text-xs text-[var(--muted)]">
          {withData.length ? `${alignedN}/${withData.length} aligned` : "—"}
          <span className="block text-[var(--faint)]">set per sub-project below</span>
        </div>
      </div>
      {isOpen && (
        <div className="border-t border-[var(--border)] bg-[var(--bg)]/40 pb-2 pl-6">
          {[...(head ? [head] : []), ...shown].map((p) => (
            <ProjectRow key={p.no} p={p} sub isOpen={openSub === p.no} onToggle={() => setOpenSub(openSub === p.no ? null : p.no)} versions={versions} drivesRead={drivesRead} saveCheck={saveCheck} />
          ))}
          {hiddenN > 0 && <p className="px-4 pt-2 text-xs text-[var(--faint)]">{hiddenN} more sub-project{hiddenN === 1 ? "" : "s"} hidden by the filter</p>}
        </div>
      )}
    </div>
  );
}

function RevitCheck({ check, versions, onChange }: { check: Check; versions: string[]; onChange: (c: Check) => void }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <label className="inline-flex cursor-pointer items-center gap-1.5">
        <input type="checkbox" checked={!!check.aligned} onChange={(e) => onChange({ aligned: e.target.checked })} className="h-4 w-4 accent-[var(--green)]" />
        <span className={check.aligned ? "text-[var(--green)]" : "text-[var(--muted)]"}>Aligned</span>
      </label>
      <select value={check.revit || ""} onChange={(e) => onChange({ revit: e.target.value })} aria-label="Revit version" className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 text-xs">
        <option value="">Revit —</option>
        {versions.map((v) => (
          <option key={v} value={v}>
            Revit {v}
          </option>
        ))}
      </select>
      {check.at && <span className="text-[11px] text-[var(--faint)]">{when(check.at)}</span>}
    </span>
  );
}

