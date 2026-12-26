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
import { e57Access, e57Folder, readE57Folder } from "@/lib/e57-folder";
import { scanAllDrives, useDriveFolders } from "@/components/data/DriveFolders";
import ProjectFocus, { ProjectLinks, inProject, useProjectParam } from "@/components/ui/ProjectFocus";
import { ManualFields, ProjectNotes, useManual } from "@/components/ManualPanel";
import { DRIVE_LABEL, type ManualDrive, type ManualStore } from "@/lib/project-manual-types";

// Every active project: IVION's processed data, what is on the project drives
// (T: and archives), and your Revit check (aligned, version 2022–2027).

type Check = { aligned?: boolean; revit?: string; at?: string };
type Missing = { name: string; processedAt: string | null; recordedAt: string | null };
type DriveState = "missing" | "ok" | "noFolder" | "noIvion" | "notScanned";
type Unit = { key: string; label: string; ivionSites: string[]; driveSite: string | null; processed: number; latestProcessed: string | null; files: number; latestFile: string | null; missing: Missing[]; state: DriveState; check: Check };
type Project = { no: string; name: string; client: string; status: string; added: string; folders: string[]; unit: Unit; sites: Unit[]; hand?: { drive?: ManualDrive; folder?: string } };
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
type Show = "all" | "production" | "awaiting" | "missing" | "notAligned" | "hand" | "notes";
type Post = (b: Record<string, unknown>) => Promise<boolean>;
// Rows: project · IVION · drives · Revit · open.
const COLS = "md:grid-cols-[minmax(0,2.4fr)_minmax(0,1.1fr)_minmax(0,1.5fr)_minmax(0,1.5fr)_1rem] md:gap-4";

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
  const { store: manual, post } = useManual();
  const { folders, loaded: driveListLoaded } = useDriveFolders();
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
    const done = (ok: boolean, n: number, noAccess = false) => {
      if (forced) window.postMessage({ source: "bimstream-dashboard", type: "drive-scan-done", ok, n, noAccess }, window.location.origin);
    };
    if (tried.current) return;
    if (!folders.some((f) => f.access === "granted")) {
      // The folder list loads first; with none added or readable in this
      // browser SyncHub is told so (and leaves it to the browser that can).
      if (forced && driveListLoaded) {
        tried.current = true;
        done(false, 0, true);
      }
      return;
    }
    // Only when SyncHub asks (10:00 and 17:00, or "Read project drives"):
    // opening the page does not read the drives again.
    if (!forced) return;
    tried.current = true;
    setTimeout(async () => {
      setScanning("Reading the project drives");
      let n = 0;
      try {
        n = await scanAllDrives((s) => setScanning(s));
        // The E57 folder too (ACC backup), so new downloads are found by themselves.
        const h = await e57Folder();
        if (h && (await e57Access(h, false)) === "granted") await readE57Folder(h).catch(() => false);
        if (n) await load();
      } catch {
        // shown as "not read" on the drives line
      } finally {
        setScanning(null);
        done(n > 0, n);
      }
    }, 0);
  }, [folders, load, driveListLoaded]);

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
    const e = manual.projects[p.no];
    if (f === "hand") return !!(e?.drive || e?.folder);
    if (f === "notes") return (e?.notes?.length || 0) > 0;
    if (f === "production") return /production/i.test(p.status);
    if (f === "awaiting") return /awaiting/i.test(p.status);
    if (f === "missing") return p.unit.state === "missing" || p.unit.state === "noFolder";
    if (f === "notAligned") return p.unit.processed > 0 && !aligned(p);
    return true;
  }, [manual]);
  const members = (g: { head: Project | null; subs: Project[] }) => [...(g.head ? [g.head] : []), ...g.subs];
  const counts = useMemo(() => {
    const c = (f: Show) => groups.filter((g) => members(g).some((p) => fits(p, f))).length;
    return { all: groups.length, production: c("production"), awaiting: c("awaiting"), missing: c("missing"), notAligned: c("notAligned"), hand: c("hand"), notes: c("notes") };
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
          <Chip active={show === "hand"} onClick={() => setShow("hand")} count={counts.hand}>
            Set by hand
          </Chip>
          <Chip active={show === "notes"} onClick={() => setShow("notes")} count={counts.notes}>
            With notes
          </Chip>
        </ChipRow>
      </div>
      {error && <p className="px-4 pb-3 text-sm text-[var(--red)]">{error}</p>}
      <div className={`hidden h-8 items-center border-y border-[var(--border)] px-3.5 text-[11px] text-[var(--faint)] md:grid ${COLS}`}>
        <span className="pl-6">Project</span>
        <span>IVION · processed</span>
        <span>Project drives</span>
        <span>Revit</span>
        <span />
      </div>
      {project && (
        <div className="px-4">
          <ProjectFocus no={project} onClear={clearProject} count={data ? list.length : undefined} />
        </div>
      )}
      <div className="border-t border-[var(--border)] md:border-t-0">
        {!data && !error ? (
          <p className="px-4 py-6 text-sm text-[var(--faint)]">Loading…</p>
        ) : list.length ? (
          list.map((g) =>
            !g.subs.length && g.head ? (
              <ProjectRow key={g.main} p={g.head} isOpen={open === g.head.no || open === `g:${g.main}`} onToggle={() => setOpen(open === g.head!.no ? null : g.head!.no)} versions={versions} drivesRead={!!data?.drives.length} saveCheck={saveCheck} manual={manual} post={post} />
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
                manual={manual}
                post={post}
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

// One project in one slim line (IVION, drives, Revit); opened: its folder,
// sites and the datasets missing from the drives, what can be set by hand,
// and notes. `sub`: shown inside its main project.
function ProjectRow({ p, isOpen, onToggle, versions, drivesRead, saveCheck, sub, manual, post }: { p: Project; isOpen: boolean; onToggle: () => void; versions: string[]; drivesRead: boolean; saveCheck: (no: string, site: string, c: Check) => void; sub?: boolean; manual: ManualStore; post: Post }) {
  const portfolio = p.sites.length > 0;
  const entry = manual.projects[p.no];
  const handDrive = entry?.drive?.state || p.hand?.drive;
  const dr = DRIVE[p.unit.state];
  const notes = entry?.notes?.length || 0;
  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), onToggle())}
        aria-expanded={isOpen}
        className={`grid cursor-pointer gap-1 border-b border-[var(--border)] px-3.5 py-2 hover:bg-white/[0.02] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)] md:h-10 md:items-center md:py-0 ${COLS} ${isOpen ? "bg-white/[0.03]" : ""} ${sub ? "bg-[var(--bg)]/60" : ""}`}
      >
        <span className={`flex min-w-0 items-baseline gap-2 ${sub ? "pl-6" : ""}`}>
          {!sub && <span className="self-center text-[var(--faint)]">{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span>}
          <span className={`num shrink-0 whitespace-nowrap text-[12.5px] font-semibold ${sub ? "text-[var(--muted)]" : "text-[var(--accent)]"}`}>P{p.no}</span>
          <span className="truncate text-[13px] font-medium" title={p.name}>
            {p.name}
          </span>
          <span className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--faint)]">{[p.client, p.status, portfolio ? `${p.sites.length} sites` : ""].filter(Boolean).join(" · ")}</span>
          {notes > 0 && <span className="shrink-0 text-[11px] text-[var(--faint)]">💬 {notes}</span>}
        </span>
        <span className="min-w-0 truncate text-[12px]">
          <span className="text-[11px] text-[var(--faint)] md:hidden">IVION: </span>
          {p.unit.processed ? (
            <>
              {p.unit.processed} datasets <span className="text-[11px] text-[var(--faint)]">latest {when(p.unit.latestProcessed)}</span>
            </>
          ) : (
            <span className="text-[var(--faint)]">no processed data</span>
          )}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-[12px]" title={p.unit.files ? `${p.unit.files} point-cloud files · newest ${when(p.unit.latestFile)}` : p.folders.length ? "folder found, no point-cloud files" : drivesRead ? "no project folder found" : ""}>
          <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ backgroundColor: handDrive ? (handDrive === "ok" ? "var(--green)" : "var(--faint)") : TONE[dr.tone] }} />
          <span className="truncate">{handDrive ? DRIVE_LABEL[handDrive] : dr.label(p.unit)}</span>
          {(entry?.drive || entry?.folder || p.hand) && <span className="h-[5px] w-[5px] shrink-0 rounded-full bg-[var(--amber)]" aria-label="Set by hand" />}
        </span>
        <span className="min-w-0 text-[12px]" onClick={(e) => e.stopPropagation()}>
          {portfolio ? (
            <span className="text-[var(--muted)]">
              {p.sites.filter((u) => u.check.aligned).length}/{p.sites.length} sites aligned <span className="text-[11px] text-[var(--faint)]">· per site inside</span>
            </span>
          ) : (
            <RevitCheck check={p.unit.check} versions={versions} onChange={(c) => saveCheck(p.no, "", c)} />
          )}
        </span>
        <span className="hidden justify-end text-[var(--faint)] md:flex">{isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
      </div>
      {isOpen && (
        <div className={`border-b border-[var(--border)] bg-[var(--bg)] px-3.5 py-4 ${sub ? "md:pl-16" : "md:pl-12"}`}>
          <ProjectLinks no={p.no} here="data" />
          <p className="pt-2 text-xs text-[var(--faint)]">
            {p.folders.length ? `Folder: ${p.folders.join(" · ")}` : drivesRead ? "No project folder found on the drives." : "Drives not read yet."}
            {p.unit.files ? ` · ${p.unit.files} point-cloud files, newest ${when(p.unit.latestFile)}` : ""}
          </p>
          {portfolio && (
            <>
              <p className="pb-1 pt-3 text-xs font-semibold">Sites</p>
              <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                {p.sites.map((u) => (
                  <li key={u.key} className="grid gap-1 px-3 py-2 text-xs md:grid-cols-[minmax(0,1.9fr)_minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1.3fr)] md:gap-3">
                    <span className="min-w-0">
                      <span className="font-medium">{u.label}</span>
                      <span className="block truncate text-[var(--faint)]">
                        {u.ivionSites.length ? `IVION: ${u.ivionSites.join(", ")}` : "not on IVION"}
                        {u.driveSite ? "" : u.files ? " · checked against the whole project folder" : " · no drive folder matched"}
                      </span>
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
              <ul className="max-h-56 divide-y divide-[var(--border)] overflow-y-auto rounded-lg border border-[var(--border)]">
                {p.unit.missing.map((m) => (
                  <li key={m.name} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-1.5 text-xs">
                    <span className="truncate font-medium" title={m.name}>
                      {m.name}
                    </span>
                    <span className="num text-[var(--faint)]">processed {when(m.processedAt)}</span>
                  </li>
                ))}
              </ul>
              <p className="pt-1 text-[11px] text-[var(--faint)]">Matched by the scan date in file names (e.g. 12.14.26), or a point-cloud file newer than the processing date.</p>
            </>
          )}
          {!portfolio && !p.unit.missing.length && <p className="pt-2 text-xs text-[var(--faint)]">Nothing on IVION missing from the drives.</p>}

          <div className="mt-4 grid gap-6 border-t border-[var(--border)] pt-4 md:grid-cols-2">
            <ManualFields no={p.no} entry={entry} fields={["drive", "folder"]} post={post} auto={{ drive: p.hand?.drive ? undefined : dr.label(p.unit), folder: p.folders.find((f) => !f.startsWith("Set by hand")) }} />
            <ProjectNotes no={p.no} entry={entry} post={post} />
          </div>
        </div>
      )}
    </div>
  );
}

const TONE: Record<string, string> = { amber: "var(--amber)", green: "var(--green)", red: "var(--red)", neutral: "var(--faint)", blue: "var(--accent)" };

// A main project number with its sub-projects (769 → 769-1, 769-21 …): one
// line with the totals; the sub-projects, each with its own checks, inside.
function GroupRow({ main, head, subs, shown, isOpen, onToggle, openSub, setOpenSub, versions, drivesRead, saveCheck, manual, post }: { main: string; head: Project | null; subs: Project[]; shown: Project[]; isOpen: boolean; onToggle: () => void; openSub: string | null; setOpenSub: (v: string | null) => void; versions: string[]; drivesRead: boolean; saveCheck: (no: string, site: string, c: Check) => void; manual: ManualStore; post: Post }) {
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
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className={`grid w-full gap-1 border-b border-[var(--border)] px-3.5 py-2 text-left hover:bg-white/[0.02] md:h-10 md:items-center md:py-0 ${COLS} ${isOpen ? "bg-white/[0.03]" : ""}`}
      >
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="self-center text-[var(--faint)]">{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span>
          <span className="num shrink-0 text-[12.5px] font-semibold text-[var(--accent)]">P{main}</span>
          <span className="truncate text-[13px] font-medium" title={name}>
            {name}
          </span>
          <span className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--faint)]">
            {[head?.client || subs[0]?.client, `${subs.length} sub-project${subs.length === 1 ? "" : "s"}`, prod ? `${prod} in production` : "", awaiting ? `${awaiting} awaiting data` : ""].filter(Boolean).join(" · ")}
          </span>
        </span>
        <span className="min-w-0 truncate text-[12px]">
          {processed ? (
            <>
              {processed} datasets <span className="text-[11px] text-[var(--faint)]">latest {when(latest)}</span>
            </>
          ) : (
            <span className="text-[var(--faint)]">no processed data</span>
          )}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-[12px]">
          <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ backgroundColor: missing ? "var(--amber)" : drivesRead ? "var(--green)" : "var(--accent)" }} />
          <span className="truncate">{missing ? `${missing} sub-project${missing === 1 ? "" : "s"} with data not on the drive` : drivesRead ? "Drive up to date" : "Drives not read yet"}</span>
        </span>
        <span className="min-w-0 truncate text-[12px] text-[var(--muted)]">
          {withData.length ? `${alignedN}/${withData.length} aligned` : "—"} <span className="text-[11px] text-[var(--faint)]">· per sub-project inside</span>
        </span>
        <span className="hidden justify-end text-[var(--faint)] md:flex">{isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
      </button>
      {isOpen && (
        <div>
          {[...(head ? [head] : []), ...shown].map((p) => (
            <ProjectRow key={p.no} p={p} sub isOpen={openSub === p.no} onToggle={() => setOpenSub(openSub === p.no ? null : p.no)} versions={versions} drivesRead={drivesRead} saveCheck={saveCheck} manual={manual} post={post} />
          ))}
          {hiddenN > 0 && <p className="border-b border-[var(--border)] px-4 py-2 text-xs text-[var(--faint)]">{hiddenN} more sub-project{hiddenN === 1 ? "" : "s"} hidden by the filter</p>}
        </div>
      )}
    </div>
  );
}

function RevitCheck({ check, versions, onChange }: { check: Check; versions: string[]; onChange: (c: Check) => void }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <label className="inline-flex cursor-pointer items-center gap-1.5">
        <input type="checkbox" checked={!!check.aligned} onChange={(e) => onChange({ aligned: e.target.checked })} className="h-3.5 w-3.5 accent-[var(--green)]" />
        <span className={check.aligned ? "text-[var(--green)]" : "text-[var(--muted)]"}>Aligned</span>
      </label>
      <select value={check.revit || ""} onChange={(e) => onChange({ revit: e.target.value })} aria-label="Revit version" className="h-7 rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 text-xs">
        <option value="">Revit —</option>
        {versions.map((v) => (
          <option key={v} value={v}>
            Revit {v}
          </option>
        ))}
      </select>
      {check.at && <span className="hidden text-[11px] text-[var(--faint)] 2xl:inline">{when(check.at)}</span>}
    </span>
  );
}

