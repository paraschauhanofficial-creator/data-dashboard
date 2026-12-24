"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, ChevronRight, ExternalLink, Link2, RefreshCw } from "lucide-react";
import { PageShell, Panel, PageLoading } from "@/components/ui/Page";
import SubTabs from "@/components/ui/SubTabs";
import Button from "@/components/ui/Button";
import Pill, { type Tone } from "@/components/ui/Pill";
import Modal from "@/components/ui/Modal";
import { Chip, ChipRow, SearchBox, inputClass } from "@/components/ui/Controls";
import SortSelect from "@/components/ui/SortSelect";
import { sortProjects, type ProjectSort } from "@/lib/sort-projects";
import { authFetch } from "@/lib/auth-fetch";
import { useSnapshot } from "@/lib/use-snapshot";
import ProjectFocus, { ProjectLinks, inProject, useProjectParam } from "@/components/ui/ProjectFocus";
import type { Counts, DsState, IvionView, ViewDataset, ViewProject, ViewSite, ViewTask } from "@/lib/ivion-view";

// IVION: what is happening now, what is being processed, and what is in
// dataset management. One saved result (worked out on the server after each
// SyncHub read, see lib/ivion-view.ts), read straight from Supabase.

const IVION = "https://bimstream.iv.navvis.com";
type Tab = "now" | "processing" | "dm";
const DAY = 86_400_000;

const STATE: Record<DsState, { label: string; tone: Tone; color: string }> = {
  failed: { label: "Upload failed", tone: "red", color: "var(--red)" },
  uploading: { label: "Uploading", tone: "amber", color: "#C98A3A" },
  ready: { label: "Ready for processing", tone: "red", color: "var(--red)" },
  processing: { label: "Processing", tone: "amber", color: "var(--amber)" },
  processed: { label: "Processed, not added", tone: "blue", color: "var(--accent)" },
  added: { label: "Added, not in a bundle", tone: "blue", color: "#8B7CF6" },
  bundled: { label: "In a bundle", tone: "green", color: "var(--green)" },
};
const STAGE: Record<ViewProject["stage"], { label: string; tone: Tone }> = {
  "coming in": { label: "Data coming in", tone: "amber" },
  processing: { label: "Processing", tone: "amber" },
  "to add": { label: "To add to dataset management", tone: "blue" },
  "to bundle": { label: "To bundle", tone: "blue" },
  done: { label: "Done", tone: "green" },
  "no data": { label: "No data in IVION", tone: "neutral" },
};

const ms = (x?: string | null) => (x ? Date.parse(x) || 0 : 0);
const when = (x?: string | null) =>
  x ? new Date(x).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—";
const ago = (x?: string | null, now = Date.now()) => {
  if (!x) return "—";
  const m = Math.round((now - ms(x)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};
const num = (n: number) => n.toLocaleString("en-US");
// "VLX_P789-3_..._SC01_12.17.26_NK 2026-12-18_19.03.30_738 VLX 1" → first part, readable.
const short = (name: string) => name.split(" ")[0].replace(/_/g, " ");

export default function IvionPageWrap() {
  return (
    <Suspense fallback={<PageLoading />}>
      <IvionPage />
    </Suspense>
  );
}

function IvionPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { data: all, loading, error, refresh } = useSnapshot<IvionView>("ivion", "/api/ivion?view=1");
  // ?project=804: that project only.
  const [project, clearProject] = useProjectParam();
  const data = useMemo(
    () => (all && project ? { ...all, projects: all.projects.filter((p) => inProject(project, p.no, p.subs.map((x) => x.no))) } : all),
    [all, project]
  );
  const [now] = useState(() => Date.now());

  // ?tab=now|processing|dm (older links: health, projects → now), ?site=NAME,
  // ?filter=… from the Dashboard.
  const filterParam = params.get("filter") || "";
  const tabParam = params.get("tab") || "";
  const tab: Tab =
    tabParam === "processing" || ["uploading", "ready", "processing", "processed"].includes(filterParam)
      ? "processing"
      : tabParam === "dm" || ["bundled", "added", "dm"].includes(filterParam)
        ? "dm"
        : "now";
  const pick = (id: string) => {
    const q = new URLSearchParams();
    if (id !== "now") q.set("tab", id);
    if (project) q.set("project", project);
    router.replace(q.toString() ? `/ivion?${q}` : "/ivion", { scroll: false });
  };

  const [q, setQ] = useState(() => params.get("site") || "");
  const [sort, setSort] = useState<ProjectSort>("attention");
  const [linking, setLinking] = useState<ViewSite | null>(null);
  const [asked, setAsked] = useState(false);

  async function post(body: Record<string, unknown>) {
    await authFetch("/api/ivion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    // The saved result is rebuilt and the page told; ask once more to be sure.
    setTimeout(refresh, 6000);
  }

  const counts = useMemo(() => {
    if (!data) return { processing: 0, dm: 0 };
    const all = data.projects.flatMap((p) => [p, ...p.subs]);
    const has = (p: ViewProject, ...st: DsState[]) => p.sites.some((s) => s.datasets.some((d) => st.includes(d.state)));
    return {
      processing: data.projects.filter((p) => [p, ...p.subs].some((x) => has(x, "uploading", "failed", "ready", "processing", "processed"))).length,
      dm: all.filter((p) => has(p, "added")).length,
    };
  }, [data]);

  if (loading && !data) return <PageLoading />;

  return (
    <PageShell
      title="IVION"
      subtitle={
        data?.readAt
          ? `Read by SyncHub at 6 AM and 8 PM (projects awaiting data, new and busy sites), hourly while sites are processing. Last read ${ago(data.readAt, now)}${data.lastFullAt ? `, last full read ${ago(data.lastFullAt, now)}` : ""}.`
          : "Waiting for SyncHub's first read of IVION."
      }
      action={
        <Button
          onClick={() => {
            setAsked(true);
            post({ action: "refresh" });
          }}
          disabled={asked || !!data?.refreshAt}
        >
          <RefreshCw size={15} />
          {asked || data?.refreshAt ? "Full read asked" : "Read every site now"}
        </Button>
      }
    >
      <SubTabs
        label="IVION sections"
        active={tab}
        onPick={pick}
        tabs={[
          { id: "now", label: "Now", count: data?.cards.needsLook || null, dot: data?.running.length ? "amber" : undefined },
          { id: "processing", label: "Processing", count: counts.processing || null },
          { id: "dm", label: "Dataset management", count: counts.dm || null },
        ]}
      />
      {error && !data && <p className="text-sm text-[var(--red)]">{error}</p>}
      <ProjectFocus no={project} onClear={clearProject} count={data?.projects.length} />
      {data && (
        <>
          {tab === "now" && <NowTab data={data} now={now} q={q} setQ={setQ} sort={sort} setSort={setSort} onLink={setLinking} onTick={(site, field, on) => post({ action: "handover", site, field, on })} />}
          {tab === "processing" && <ProcessingTab data={data} now={now} q={q} setQ={setQ} sort={sort} setSort={setSort} />}
          {tab === "dm" && <DmTab data={data} q={q} setQ={setQ} sort={sort} setSort={setSort} />}
        </>
      )}
      <LinkModal
        key={linking?.name || "none"}
        site={linking}
        projects={data?.tijori || []}
        onClose={() => setLinking(null)}
        onSave={(site, no) => {
          setLinking(null);
          post({ action: "link", site, no });
        }}
      />
    </PageShell>
  );
}

// ---------------------------------------------------------------------------
// Shared: search, sort, matching

type ListProps = { q: string; setQ: (v: string) => void; sort: ProjectSort; setSort: (v: ProjectSort) => void };

function Toolbar({ q, setQ, sort, setSort, children }: ListProps & { children?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Project, site, dataset" className="w-full sm:w-72" />
        <SortSelect value={sort} onChange={setSort} newestLabel="Newest activity" />
      </div>
      {children && <ChipRow>{children}</ChipRow>}
    </div>
  );
}

function matches(p: ViewProject, q: string) {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  const sites = [...p.sites, ...p.subs.flatMap((s) => s.sites)];
  return [p.no, `p${p.no}`, p.name, p.client, ...p.subs.map((s) => s.no), ...sites.map((s) => s.name), ...sites.map((s) => s.description || ""), ...sites.flatMap((s) => s.datasets.map((d) => d.name))].some((x) => x && x.toLowerCase().includes(t));
}
const allSites = (p: ViewProject) => [...p.sites, ...p.subs.flatMap((s) => s.sites)];
function sorted(list: ViewProject[], sort: ProjectSort, attention: (p: ViewProject) => number) {
  const base = [...list].sort((a, b) => attention(b) - attention(a) || b.latest - a.latest);
  return sortProjects(base, sort, (p) => p.no, (p) => p.latest);
}

// ---------------------------------------------------------------------------
// Now

function NowTab({ data, now, onLink, onTick, ...lp }: { data: IvionView; now: number; onLink: (s: ViewSite) => void; onTick: (site: string, field: string, on: boolean) => void } & ListProps) {
  const [show, setShow] = useState<"all" | "look" | "new" | "done" | "removed">("all");
  const c = data.cards;
  const bal = c.balance ? c.balance.used / Math.max(1, c.balance.total) : null;
  const lookSites = new Set(data.needsLook.map((x) => x.site));
  const look = (p: ViewProject) => allSites(p).some((s) => lookSites.has(s.name));
  const removedOnly = (p: ViewProject) => !p.counts.total && (p.removed.length > 0 || p.subs.some((s) => s.removed.length > 0));
  const list = sorted(
    data.projects.filter((p) => {
      if (!matches(p, lp.q)) return false;
      if (show === "look") return look(p);
      if (show === "new") return p.isNew;
      if (show === "done") return p.stage === "done";
      if (show === "removed") return removedOnly(p) || p.removed.length > 0;
      return !removedOnly(p);
    }),
    lp.sort,
    (p) => (look(p) ? 2 : 0) + (p.isNew ? 1 : 0)
  );
  const unlinked = data.unlinked.filter((s) => !lp.q || [s.name, s.description || ""].some((x) => x.toLowerCase().includes(lp.q.toLowerCase())));
  const n = (f: (p: ViewProject) => boolean) => data.projects.filter(f).length;

  return (
    <>
      {/* Cards: IVION's subscription page and processing balance */}
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Card label="Live sites" value={num(c.liveSites)} hint={`of ${num(c.sites)} sites`} />
        <Card label="Panoramas live" value={c.panoramas ? num(c.panoramas.used) : "—"} hint={c.panoramas ? `of ${num(c.panoramas.total)}` : "not read yet"} meter={c.panoramas ? c.panoramas.used / Math.max(1, c.panoramas.total) : null} />
        <Card label="Storage" value={c.storage?.used || "—"} hint={c.storage?.total ? `of ${c.storage.total}` : ""} />
        <Card label="Processing balance used" value={bal != null ? `${Math.round(bal * 100)}%` : "—"} hint={c.balance ? `${num(c.balance.total - c.balance.used)} units left` : ""} meter={bal} bad={bal != null && bal > 0.9} />
        <Card label="Unloaded bundles" value={num(c.unloadedSites)} hint="sites stored, not live" />
        <Card label="Sites needing a look" value={num(c.needsLook)} hint={c.needsLook ? "see below" : "all clear"} bad={c.needsLook > 0} />
      </div>

      <div className="mb-5 grid gap-4 xl:grid-cols-2">
        <Panel className="p-4">
          <h2 className="text-sm font-semibold">Processing now</h2>
          {data.running.length ? (
            <ul className="mt-3 divide-y divide-[var(--border)]">
              {data.running.map((t) => (
                <RunningRow key={t.site + t.name} t={t} now={now} />
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-[var(--muted)]">No processing task is running.</p>
          )}
        </Panel>
        <Panel className="p-4">
          <h2 className="text-sm font-semibold">Needs a look</h2>
          {data.needsLook.length ? (
            <ul className="mt-3 max-h-72 space-y-2 overflow-y-auto text-sm">
              {data.needsLook.map((x, i) => (
                <li key={i} className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-3">
                  <button type="button" onClick={() => lp.setQ(x.site)} className="shrink-0 text-left text-[var(--accent)] hover:underline sm:w-56 sm:truncate">
                    {x.no ? `P${x.no} · ` : ""}
                    {x.site}
                  </button>
                  <span className="text-[var(--muted)]">{x.issue}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-[var(--muted)]">Nothing looks off: every dataset is where it should be.</p>
          )}
        </Panel>
      </div>

      <h2 className="mb-2 text-sm font-semibold">Projects on IVION</h2>
      <Toolbar {...lp}>
        <Chip active={show === "all"} onClick={() => setShow("all")} count={data.projects.filter((p) => !removedOnly(p)).length}>
          All
        </Chip>
        <Chip active={show === "look"} onClick={() => setShow("look")} count={n(look)} tone="red">
          Needs a look
        </Chip>
        <Chip active={show === "new"} onClick={() => setShow("new")} count={n((p) => p.isNew)}>
          New data
        </Chip>
        <Chip active={show === "done"} onClick={() => setShow("done")} count={n((p) => p.stage === "done")}>
          Done
        </Chip>
        <Chip active={show === "removed"} onClick={() => setShow("removed")} count={n((p) => removedOnly(p) || p.removed.length > 0)}>
          Removed from IVION
        </Chip>
      </Toolbar>

      {unlinked.length > 0 && show === "all" && (
        <Panel className="mb-3 p-4">
          <h3 className="text-sm font-medium">Sites not linked to a project ({unlinked.length})</h3>
          <ul className="mt-2 divide-y divide-[var(--border)]">
            {unlinked.map((s) => (
              <li key={s.name} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate">{s.name}</span>
                  <span className="text-xs text-[var(--faint)]">
                    {s.datasets.length} datasets{s.description ? ` · ${s.description}` : ""}
                  </span>
                </span>
                <Button onClick={() => onLink(s)}>
                  <Link2 size={14} />
                  Link to project
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <ProjectList list={list} empty="No project matches." render={(p) => <ProjectDetail p={p} now={now} onLink={onLink} onTick={onTick} />} summary={(p) => <ProgressBar c={p.counts} />} />
    </>
  );
}

function Card({ label, value, hint, meter, bad }: { label: string; value: string; hint?: string; meter?: number | null; bad?: boolean }) {
  return (
    <Panel className="p-3.5">
      <p className="text-xs text-[var(--muted)]">{label}</p>
      <p className={`num mt-1 text-xl font-semibold ${bad ? "text-[var(--red)]" : ""}`}>{value}</p>
      {meter != null && (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-[var(--surface-2)]">
          <div className="h-full rounded-full" style={{ width: `${Math.min(100, meter * 100)}%`, backgroundColor: bad ? "var(--red)" : meter > 0.75 ? "var(--amber)" : "var(--green)" }} />
        </div>
      )}
      {hint && <p className="mt-1 text-xs text-[var(--faint)]">{hint}</p>}
    </Panel>
  );
}

function RunningRow({ t, now }: { t: ViewTask; now: number }) {
  return (
    <li className="py-2.5 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="min-w-0 truncate font-medium">
          {t.no ? `P${t.no} · ` : ""}
          {t.site}
        </span>
        <span className="text-xs text-[var(--muted)]">started {ago(t.startedAt, now)}</span>
      </div>
      <p className="truncate text-xs text-[var(--faint)]">
        {t.name} · {t.datasets} datasets{t.duration ? ` · running ${t.duration}` : ""}
      </p>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[var(--surface-2)]">
        {t.percent != null ? (
          <div className="h-full rounded-full bg-[var(--amber)]" style={{ width: `${t.percent}%` }} />
        ) : (
          <div className="h-full w-1/3 animate-pulse rounded-full bg-[var(--amber)] motion-reduce:animate-none" />
        )}
      </div>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Processing

function ProcessingTab({ data, now, ...lp }: { data: IvionView; now: number } & ListProps) {
  const [range, setRange] = useState<"14" | "30" | "90">("30");
  const recentCut = now - Number(range) * DAY;
  // Recently processed: datasets processed in the period, tracked to the bundle.
  const recent = (p: ViewProject) => allSites(p).some((s) => s.datasets.some((d) => ["processed", "added", "bundled"].includes(d.state) && ms(d.processedAt) >= recentCut));
  const waitingAction = (p: ViewProject) => allSites(p).filter((s) => s.datasets.some((d) => d.state === "processed" || d.state === "added")).length;
  const coming = (p: ViewProject) => allSites(p).some((s) => s.datasets.some((d) => ["uploading", "failed", "ready", "processing"].includes(d.state)));
  const processedList = sorted(data.projects.filter((p) => matches(p, lp.q) && recent(p)), lp.sort, waitingAction);
  const comingList = sorted(data.projects.filter((p) => matches(p, lp.q) && coming(p)), lp.sort, (p) => p.counts.failed * 3 + p.counts.ready * 2 + p.counts.uploading);

  return (
    <>
      <Toolbar {...lp}>
        {(["14", "30", "90"] as const).map((r) => (
          <Chip key={r} active={range === r} onClick={() => setRange(r)}>
            Processed in the last {r} days
          </Chip>
        ))}
      </Toolbar>
      <h2 className="mb-2 text-sm font-semibold">Recently processed</h2>
      <p className="mb-3 text-xs text-[var(--muted)]">Each dataset from processed, to added to dataset management, to in a bundle. Projects with something to do come first.</p>
      <ProjectList
        list={processedList}
        empty="Nothing was processed in this period."
        summary={(p) => <ProgressBar c={p.counts} only={["processed", "added", "bundled"]} />}
        render={(p) => <DatasetGroups p={p} keep={(d) => ["processed", "added", "bundled"].includes(d.state) && ms(d.processedAt) >= recentCut} mode="track" />}
      />
      <h2 className="mb-2 mt-8 text-sm font-semibold">Coming in</h2>
      <p className="mb-3 text-xs text-[var(--muted)]">New datasets uploading, or uploaded and not processed yet.</p>
      <ProjectList
        list={comingList}
        empty="No new data is waiting."
        summary={(p) => <ProgressBar c={p.counts} only={["failed", "uploading", "ready", "processing"]} />}
        render={(p) => <DatasetGroups p={p} keep={(d) => ["uploading", "failed", "ready", "processing"].includes(d.state)} mode="incoming" />}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Dataset management

function DmTab({ data, ...lp }: { data: IvionView } & ListProps) {
  const [show, setShow] = useState<"all" | "nobundle" | "loaded" | "unloaded">("all");
  const inDm = (s: ViewSite, d: ViewDataset) =>
    (d.state === "added" && (show === "all" || show === "nobundle")) ||
    (d.state === "bundled" && (show === "all" || (show === "loaded" && s.bundleState !== "unloaded") || (show === "unloaded" && s.bundleState === "unloaded")));
  const has = (p: ViewProject) => allSites(p).some((s) => s.datasets.some((d) => inDm(s, d)));
  const list = sorted(data.projects.filter((p) => matches(p, lp.q) && has(p)), lp.sort, (p) => p.counts.added);
  const n = (f: (s: ViewSite, d: ViewDataset) => boolean) => data.projects.filter((p) => allSites(p).some((s) => s.datasets.some((d) => f(s, d)))).length;
  return (
    <>
      <Toolbar {...lp}>
        <Chip active={show === "all"} onClick={() => setShow("all")} count={n((s, d) => d.state === "added" || d.state === "bundled")}>
          All
        </Chip>
        <Chip active={show === "nobundle"} onClick={() => setShow("nobundle")} count={n((s, d) => d.state === "added")} tone="red">
          Not in a bundle
        </Chip>
        <Chip active={show === "loaded"} onClick={() => setShow("loaded")} count={n((s, d) => d.state === "bundled" && s.bundleState !== "unloaded")}>
          In a bundle, loaded
        </Chip>
        <Chip active={show === "unloaded"} onClick={() => setShow("unloaded")} count={n((s, d) => d.state === "bundled" && s.bundleState === "unloaded")}>
          In a bundle, unloaded
        </Chip>
      </Toolbar>
      <ProjectList
        list={list}
        empty="No dataset matches."
        summary={(p) => <ProgressBar c={p.counts} only={["added", "bundled"]} />}
        render={(p) => <DatasetGroups p={p} keep={(d, s) => inDm(s, d)} mode="dm" />}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Project list with dropdowns

function ProjectList({ list, empty, render, summary }: { list: ViewProject[]; empty: string; render: (p: ViewProject) => React.ReactNode; summary: (p: ViewProject) => React.ReactNode }) {
  // Opened at one project (?project=): its dropdown starts open.
  const asked = useSearchParams().get("project");
  const [open, setOpen] = useState<Record<string, boolean>>(() => (list.length === 1 && asked ? { [list[0].no]: true } : {}));
  const [limit, setLimit] = useState(40);
  if (!list.length) return <Panel className="p-5 text-sm text-[var(--muted)]">{empty}</Panel>;
  return (
    <Panel className="overflow-hidden">
      <ul className="divide-y divide-[var(--border)]">
        {list.slice(0, limit).map((p) => {
          const isOpen = !!open[p.no];
          const st = STAGE[p.stage];
          return (
            <li key={p.no}>
              <button type="button" onClick={() => setOpen((o) => ({ ...o, [p.no]: !isOpen }))} aria-expanded={isOpen} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-[var(--surface-2)]">
                <span className="mt-0.5 text-[var(--faint)]">{isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
                <span className="grid min-w-0 flex-1 gap-2 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:items-center">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="num font-semibold text-[var(--accent)]">P{p.no}</span>
                      <span className="truncate font-medium">{p.name || "Not in Tijori"}</span>
                      {p.isNew && <Pill tone="blue">New data</Pill>}
                      {p.issues > 0 && <Pill tone="red">{p.issues === 1 ? "1 issue" : `${p.issues} issues`}</Pill>}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-[var(--faint)]">
                      {[p.client, p.status, p.subs.length ? `${p.subs.length} sub-projects` : "", `${allSites(p).length} ${allSites(p).length === 1 ? "site" : "sites"}`, `${p.counts.total} datasets · ${num(p.counts.panoramas)} panos`].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="min-w-0 flex-1">{summary(p)}</span>
                    <Pill tone={st.tone}>{st.label}</Pill>
                  </span>
                </span>
              </button>
              {isOpen && (
                <div className="border-t border-[var(--border)] bg-[var(--bg)] px-4 py-4">
                  {p.name && <ProjectLinks no={p.no} here="ivion" className="mb-3" />}
                  {render(p)}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {list.length > limit && (
        <div className="border-t border-[var(--border)] p-3 text-center">
          <Button onClick={() => setLimit((l) => l + 40)}>Show more ({list.length - limit})</Button>
        </div>
      )}
    </Panel>
  );
}

// Segmented bar of where the datasets are.
function ProgressBar({ c, only }: { c: Counts; only?: DsState[] }) {
  const keys = (only || (Object.keys(STATE) as DsState[])).filter((k) => c[k]);
  const total = keys.reduce((a, k) => a + c[k], 0);
  if (!total) return <span className="text-xs text-[var(--faint)]">—</span>;
  return (
    <span className="block" title={keys.map((k) => `${STATE[k].label}: ${c[k]}`).join(" · ")}>
      <span className="flex h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
        {keys.map((k) => (
          <span key={k} style={{ width: `${(c[k] / total) * 100}%`, backgroundColor: STATE[k].color }} />
        ))}
      </span>
      <span className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-[var(--muted)]">
        {keys.map((k) => (
          <span key={k} className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: STATE[k].color }} />
            {c[k]} {STATE[k].label.toLowerCase()}
          </span>
        ))}
      </span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Inside a project: sub-projects, sites, datasets

function ProjectDetail({ p, now, onLink, onTick }: { p: ViewProject; now: number; onLink: (s: ViewSite) => void; onTick: (site: string, field: string, on: boolean) => void }) {
  const groups = [{ no: p.no, name: p.name, sites: p.sites, removed: p.removed, stage: p.stage }, ...p.subs.map((s) => ({ no: s.no, name: s.name, sites: s.sites, removed: s.removed, stage: s.stage }))].filter((g) => g.sites.length || g.removed.length);
  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <div key={g.no}>
          {(p.subs.length > 0 || g.no !== p.no) && (
            <p className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="num font-semibold">P{g.no}</span>
              <span className="text-[var(--muted)]">{g.name}</span>
              <Pill tone={STAGE[g.stage].tone}>{STAGE[g.stage].label}</Pill>
            </p>
          )}
          <div className="space-y-3">
            {g.sites.map((s) => (
              <SiteBlock key={s.name} s={s} now={now} onLink={onLink} onTick={onTick} />
            ))}
          </div>
          {g.removed.length > 0 && (
            <details className="mt-2 text-xs text-[var(--muted)]">
              <summary className="cursor-pointer">{g.removed.length} {g.removed.length === 1 ? "dataset" : "datasets"} removed from IVION</summary>
              <ul className="mt-1.5 space-y-1 pl-4">
                {g.removed.map((r) => (
                  <li key={r.site + r.name}>
                    {short(r.name)} · recorded {when(r.recordedAt)} · on {r.site}
                    {r.goneAt ? ` · gone ${ago(r.goneAt, now)}` : ""}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}

const LIVE: Record<ViewSite["live"], { label: string; tone: Tone }> = {
  live: { label: "Live", tone: "green" },
  unloaded: { label: "Unloaded", tone: "amber" },
  empty: { label: "Empty", tone: "neutral" },
  unknown: { label: "Not read", tone: "neutral" },
};

function SiteBlock({ s, now, onLink, onTick }: { s: ViewSite; now: number; onLink: (s: ViewSite) => void; onTick: (site: string, field: string, on: boolean) => void }) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2.5">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
            {s.name}
            <Pill tone={LIVE[s.live].tone}>{LIVE[s.live].label}</Pill>
          </span>
          <span className="text-xs text-[var(--faint)]">
            {s.live === "live" ? `${num(s.panoramas)} panos live · ` : ""}
            {s.storage ? `${s.storage} stored · ` : ""}
            {s.bundles ? `${s.bundles.length} ${s.bundles.length === 1 ? "bundle" : "bundles"}` : "bundles not read yet"}
            {s.readAt ? ` · read ${ago(s.readAt, now)}` : ""}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onLink(s)} className="text-xs text-[var(--muted)] hover:text-[var(--text)]">
            {s.how === "you" ? "Change link" : "Linked by " + (s.how || "?")}
          </button>
          <a href={`${IVION}/`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-[var(--accent)] hover:underline">
            Open IVION <ExternalLink size={12} />
          </a>
        </span>
      </div>
      {s.issues.length > 0 && (
        <ul className="space-y-1 border-b border-[var(--border)] bg-[var(--red)]/5 px-3 py-2 text-xs text-[var(--red)]">
          {s.issues.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      )}
      <DatasetTable list={s.datasets} mode="all" bundleState={s.bundleState} />
      <div className="flex flex-wrap items-center gap-4 border-t border-[var(--border)] px-3 py-2 text-xs text-[var(--muted)]">
        <span>Handover:</span>
        {(["cropped", "cerqa", "nas"] as const).map((f) => (
          <label key={f} className="inline-flex cursor-pointer items-center gap-1.5">
            <input type="checkbox" checked={!!s.handover[f]} onChange={(e) => onTick(s.name, f, e.target.checked)} />
            {f === "cropped" ? "Cropped" : f === "cerqa" ? "On CERQA" : "On NAS"}
          </label>
        ))}
      </div>
    </div>
  );
}

function DatasetGroups({ p, keep, mode }: { p: ViewProject; keep: (d: ViewDataset, s: ViewSite) => boolean; mode: "track" | "incoming" | "dm" }) {
  const groups = [{ no: p.no, name: p.name, sites: p.sites }, ...p.subs.map((s) => ({ no: s.no, name: s.name, sites: s.sites }))];
  return (
    <div className="space-y-4">
      {groups.map((g) =>
        g.sites.map((s) => {
          const list = s.datasets.filter((d) => keep(d, s));
          if (!list.length) return null;
          return (
            <div key={g.no + s.name} className="rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              <p className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-3 py-2 text-sm">
                {(p.subs.length > 0 || g.no !== p.no) && <span className="num font-semibold">P{g.no}</span>}
                <span className="font-medium">{s.name}</span>
                {mode === "dm" && <Pill tone={s.bundleState === "unloaded" ? "amber" : s.bundleState === "loaded" ? "green" : "neutral"}>{s.bundleState === "loaded" ? "Bundle loaded" : s.bundleState === "unloaded" ? "Bundle unloaded" : s.bundleState === "partly" ? "Some bundles loaded" : s.bundleState === "none" ? "No bundle yet" : "Bundles not read"}</Pill>}
              </p>
              <DatasetTable list={list} mode={mode} bundleState={s.bundleState} />
            </div>
          );
        })
      )}
    </div>
  );
}

// One dataset per row; on phones each row stacks.
function DatasetTable({ list, mode, bundleState }: { list: ViewDataset[]; mode: "all" | "track" | "incoming" | "dm"; bundleState: ViewSite["bundleState"] }) {
  if (!list.length) return <p className="px-3 py-3 text-sm text-[var(--faint)]">No datasets on this site.</p>;
  return (
    <ul className="divide-y divide-[var(--border)]">
      {list.map((d) => (
        <li key={d.key} className="grid gap-2 px-3 py-2.5 text-sm md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)] md:items-center md:gap-4">
          <span className="min-w-0">
            <span className="block truncate" title={d.name}>
              {short(d.name)}
            </span>
            <span className="text-xs text-[var(--faint)]">
              {num(d.panoramas)} panos{d.size ? ` · ${d.size}` : ""}
              {d.isNew && <span className="ml-2 text-[var(--accent)]">New</span>}
            </span>
            {d.flags.map((f) => (
              <span key={f} className="mt-0.5 block text-xs text-[var(--red)]">
                {f}
              </span>
            ))}
          </span>
          <Fact k="Recorded" v={d.recordedAt ? when(d.recordedAt) + (d.recordedFrom === "file name" ? " (scanner clock)" : "") : "—"} />
          {mode === "incoming" ? (
            <Fact k="Processing" v={d.processingStartedAt ? `started ${when(d.processingStartedAt)}` : d.state === "processing" ? "running" : "not started"} />
          ) : (
            <Fact k="Processed" v={d.processingFinishedAt ? `${when(d.processingFinishedAt)}` : d.processedAt ? when(d.processedAt) : "—"} />
          )}
          <span className="flex flex-wrap items-center gap-2">
            {mode === "track" ? <Track d={d} /> : <Pill tone={STATE[d.state].tone}>{d.state === "bundled" && bundleState === "unloaded" ? "In a bundle (unloaded)" : STATE[d.state].label}</Pill>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <span className="text-xs">
      <span className="text-[var(--faint)] md:hidden">{k}: </span>
      <span className="num text-[var(--muted)]">{v}</span>
    </span>
  );
}

// Processed → Added → In a bundle
function Track({ d }: { d: ViewDataset }) {
  const at = d.state === "bundled" ? 3 : d.state === "added" ? 2 : 1;
  const steps = ["Processed", "Added", "In a bundle"];
  return (
    <span className="flex items-center gap-1.5" aria-label={`${steps[at - 1]}`}>
      {steps.map((s, i) => (
        <span key={s} className="flex items-center gap-1.5">
          <span className={`h-2 w-2 rounded-full ${i < at ? "bg-[var(--green)]" : "border border-[var(--border-strong)]"}`} />
          <span className={`text-[11px] ${i < at ? "text-[var(--text)]" : "text-[var(--faint)]"}`}>{s}</span>
          {i < 2 && <span className="h-px w-3 bg-[var(--border)]" />}
        </span>
      ))}
    </span>
  );
}

// ---------------------------------------------------------------------------

function LinkModal({ site, projects, onClose, onSave }: { site: ViewSite | null; projects: { no: string; name?: string; client?: string }[]; onClose: () => void; onSave: (site: string, no: string | null) => void }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return projects
      .filter((p) => !t || `${p.no} ${p.name || ""} ${p.client || ""}`.toLowerCase().includes(t))
      .sort((a, b) => Number(b.no.split("-")[0]) - Number(a.no.split("-")[0]) || a.no.localeCompare(b.no))
      .slice(0, 60);
  }, [q, projects]);
  if (!site) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title="Link to a Tijori project"
      subtitle={`IVION site: ${site.name}${site.description ? ` (${site.description})` : ""}`}
      footer={site.how === "you" ? <Button onClick={() => onSave(site.name, null)}>Remove my link</Button> : undefined}
    >
      <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Project number, name or client" className={inputClass} />
      <ul className="mt-3 max-h-80 divide-y divide-[var(--border)] overflow-y-auto text-sm">
        {list.map((p) => (
          <li key={p.no}>
            <button type="button" onClick={() => onSave(site.name, p.no)} className="flex w-full gap-3 px-2 py-2 text-left hover:bg-[var(--surface-2)]">
              <span className="num w-14 shrink-0 text-[var(--accent)]">P{p.no}</span>
              <span className="min-w-0">
                <span className="block truncate">{p.name}</span>
                {p.client && <span className="block truncate text-xs text-[var(--faint)]">{p.client}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
