"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import Pill from "@/components/ui/Pill";
import { Panel, EmptyState } from "@/components/ui/Page";
import { Chip, ChipRow, SearchBox } from "@/components/ui/Controls";
import { authFetch } from "@/lib/auth-fetch";
import { everyWhileVisible } from "@/lib/every-while-visible";
import { lastDriveScan } from "@/lib/drive-scan";
import { scanAllDrives, useDriveFolders } from "@/components/data/DriveFolders";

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
const SCAN_EVERY_MS = 30 * 60000;

const when = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString("en-US", { month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit" });
};
const statusTone = (s: string) => (/production/i.test(s) ? "blue" : /awaiting/i.test(s) ? "amber" : /overdue/i.test(s) ? "red" : "neutral");
type Show = "all" | "production" | "awaiting" | "missing" | "notAligned";

export default function DataOverview() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState<Show>("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [scanning, setScanning] = useState<string | null>(null);
  const { folders } = useDriveFolders();
  const tried = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await authFetch("/api/data-overview");
      if (!res) return;
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || `Error ${res.status}`);
      setData(d);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load");
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    const stop = everyWhileVisible(load, 0);
    return () => {
      clearTimeout(t);
      stop();
    };
  }, [load]);

  // This browser has the drives: read them again if the last read is older
  // than 30 minutes (names and dates only), then show the new result.
  useEffect(() => {
    if (tried.current || !folders.length || !folders.some((f) => f.access === "granted")) return;
    if (Date.now() - lastDriveScan() < SCAN_EVERY_MS) return;
    tried.current = true;
    const t = setTimeout(async () => {
      setScanning("Reading the project drives");
      try {
        if (await scanAllDrives((s) => setScanning(s))) await load();
      } catch {
        // shown as "not read" on the drives line
      } finally {
        setScanning(null);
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
  const aligned = (p: Project) => (p.sites.length ? p.sites.every((u) => u.check.aligned) : !!p.unit.check.aligned);
  const counts = useMemo(
    () => ({
      all: projects.length,
      production: projects.filter((p) => /production/i.test(p.status)).length,
      awaiting: projects.filter((p) => /awaiting/i.test(p.status)).length,
      missing: projects.filter((p) => p.unit.state === "missing" || p.unit.state === "noFolder").length,
      notAligned: projects.filter((p) => p.unit.processed > 0 && !aligned(p)).length,
    }),
    [projects]
  );
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return projects
      .filter((p) => {
        if (show === "production" && !/production/i.test(p.status)) return false;
        if (show === "awaiting" && !/awaiting/i.test(p.status)) return false;
        if (show === "missing" && p.unit.state !== "missing" && p.unit.state !== "noFolder") return false;
        if (show === "notAligned" && (p.unit.processed === 0 || aligned(p))) return false;
        if (!t) return true;
        return [p.no, p.name, p.client, ...p.folders, ...p.unit.ivionSites].some((x) => x && x.toLowerCase().includes(t));
      })
      .sort((a, b) => {
        const rank = (p: Project) => (p.unit.state === "missing" ? 0 : p.unit.state === "noFolder" ? 1 : /production/i.test(p.status) ? 2 : /awaiting/i.test(p.status) ? 3 : 4);
        return rank(a) - rank(b) || (b.unit.latestProcessed || "").localeCompare(a.unit.latestProcessed || "") || b.no.localeCompare(a.no, undefined, { numeric: true });
      });
  }, [projects, show, q]);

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
        <SearchBox value={q} onChange={setQ} placeholder="Project number, name, client, folder" className="md:w-72" />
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
      <div className="divide-y divide-[var(--border)] border-t border-[var(--border)] md:border-t-0">
        {!data && !error ? (
          <p className="px-4 py-6 text-sm text-[var(--faint)]">Loading…</p>
        ) : list.length ? (
          list.map((p) => {
            const isOpen = open === p.no;
            const portfolio = p.sites.length > 0;
            return (
              <div key={p.no}>
                <div className="grid gap-2 px-4 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1.3fr)] md:gap-3">
                  <button type="button" onClick={() => setOpen(isOpen ? null : p.no)} aria-expanded={isOpen} className="flex min-w-0 items-start gap-1.5 text-left">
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
                      {p.unit.files ? `${p.unit.files} point-cloud files · newest ${when(p.unit.latestFile)}` : p.folders.length ? "folder found, no point-cloud files" : data?.drives.length ? "no project folder found" : ""}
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
                                <span className="block truncate text-[var(--faint)]">{u.ivionSites.length ? `IVION: ${u.ivionSites.join(", ")}` : "not on IVION"}{u.driveSite ? "" : " · no drive folder matched"}</span>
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
                        <p className="pb-1 pt-3 text-xs font-semibold">On IVION, not found on the drives</p>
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
          })
        ) : (
          <EmptyState title="No project here">Change the filter or search.</EmptyState>
        )}
      </div>
    </Panel>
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

