"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, ExternalLink, Link2, RefreshCw } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Modal from "@/components/ui/Modal";
import Pill from "@/components/ui/Pill";
import { PageShell, Panel, EmptyState } from "@/components/ui/Page";
import { Chip, ChipRow, SearchBox, inputClass } from "@/components/ui/Controls";
import { authFetch } from "@/lib/auth-fetch";

// Live view of NavVis IVION, read every hour by SyncHub through your own
// signed-in browser (sites with something processing every 5 minutes).

const IVION = "https://bimstream.iv.navvis.com";
const DONE = /^(FINISHED|FAILED|CANCEL+ED|ABORTED|ERROR|DONE|COMPLETED|SUCCESS|STOPPED)$/;

type Task = { firstSeen?: string | null; name: string; startedAt?: string | null; started?: string; duration?: string | null; status: string; datasets?: number; failed?: number; size?: string; area?: string; units?: string; percent?: number | null };
type Dataset = { firstSeen?: string | null; capturedAt?: string | null; name: string; status: string; processedAt?: string | null; panoramas?: number; area?: string; size?: string; units?: string };
type Bundle = { name: string; loaded: boolean | null; datasets?: number; maps?: number; panoramas?: number | null; panoramasTotal?: number | null };
type Upload = { name: string; status: string; recordedAt?: string | null; panoramas?: number; area?: string; size?: string; firstSeen?: string | null; processed?: boolean };
type Detail = { id?: string | null; readAt: string; tasks: Task[]; processed: Dataset[]; processedTotal?: number; uploads?: Upload[]; uploadsTotal?: number; bundles?: Bundle[] | null; unbundled?: number; bundleTasks?: string[]; error?: string | null };
type Link = { no: string; name?: string; client?: string; how: "you" | "number" | "dataset" | "code" | "name"; sure: boolean } | null;
type Site = { name: string; description?: string | null; lastPublished?: string | null; lastPublishedText?: string | null; firstSeen: string; detail: Detail | null; link: Link };
type Data = {
  sitesReadAt?: string;
  scan: { startedAt?: string; finishedAt?: string; done?: number; total?: number; kind?: string } | null;
  refreshAt?: string | null;
  instance: { storage?: { used: string; total: string }; balance?: { used: number; total: number }; panoramas?: { used: number; total: number }; readAt?: string } | null;
  sites: Site[];
  projects: { no: string; name?: string; client?: string }[];
};

const DAY = 86400000;
const num = (n: number) => n.toLocaleString("en-US");
const ago = (iso?: string | null, now = Date.now()) => {
  if (!iso) return "—";
  const m = Math.round((now - Date.parse(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} d ago` : new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};
const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
// Dataset management's Task manager keeps finished jobs; they start with IVION's icon name.
const DM_DONE = /^(check_circle|check|done|task_alt|error|cancel|highlight_off|block)\w*\b/i;
const DM_FAILED = /^(error|cancel|highlight_off|block)/i;
const dmRunning = (s: Site) => (s.detail?.bundleTasks || []).filter((x) => !DM_DONE.test(x));
const dmText = (x: string) => x.replace(/^[a-z_]+\s+/, "");
const running = (t: Task) => !!t.status && !DONE.test(t.status);
const siteUrl = (s: Site) => (s.detail?.id ? `${IVION}/?site=${s.detail.id}` : IVION);
const busy = (s: Site) => (s.detail?.tasks || []).some(running) || dmRunning(s).length > 0;
const unloaded = (s: Site) => (s.detail?.bundles || []).filter((b) => b.loaded === false);
const waiting = (s: Site) => (s.detail?.processed || []).filter((d) => d.status && d.status !== "ADDED");
const pendingUploads = (s: Site) => (s.detail?.uploads || []).filter((u) => !u.processed);
const loaded = (s: Site) => (s.detail?.bundles || []).filter((b) => b.loaded === true);
// Appeared since SyncHub started watching, within the last day.
const fresh = (firstSeen: string | null | undefined, now: number) => !!firstSeen && firstSeen !== "initial" && now - Date.parse(firstSeen) < DAY;
const freshData = (s: Site, now: number) =>
  [...(s.detail?.uploads || []), ...(s.detail?.tasks || []), ...(s.detail?.processed || [])].some((x) => fresh(x.firstSeen, now));
const isNew = (s: Site, now: number) => s.firstSeen !== "initial" && now - Date.parse(s.firstSeen) < DAY;
const lastActivity = (s: Site) => {
  const t = [s.lastPublished, ...(s.detail?.tasks || []).map((x) => x.startedAt), ...(s.detail?.processed || []).map((x) => x.processedAt)]
    .filter(Boolean)
    .map((x) => Date.parse(x as string));
  return t.length ? Math.max(...t) : 0;
};

type Filter = "all" | "busy" | "pending" | "waiting" | "unloaded" | "unpublished" | "new" | "unlinked";

export default function IvionPage() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [linking, setLinking] = useState<Site | null>(null);
  const [asked, setAsked] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const res = await authFetch("/api/ivion");
      if (!res) {
        router.push("/login");
        return;
      }
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `Error ${res.status}`);
      setData(body);
      setNow(Date.now());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load IVION");
    }
  }, [router]);

  useEffect(() => {
    load();
    const id = setInterval(load, 30_000);
    return () => clearInterval(id);
  }, [load]);

  const sites = useMemo(() => data?.sites || [], [data]);
  const scanning = !!data?.scan && !data.scan.finishedAt && !!data.scan.startedAt && now - Date.parse(data.scan.startedAt) < 2 * 3600000;

  const k = useMemo(() => {
    const published = sites.filter((s) => s.lastPublished).length;
    const withBundles = sites.filter((s) => s.detail?.bundles);
    return {
      total: sites.length,
      published,
      unpublished: sites.length - published,
      busy: sites.filter(busy).length,
      waiting: sites.filter((s) => waiting(s).length).length,
      unloadedSites: sites.filter((s) => unloaded(s).length).length,
      unloadedBundles: sites.reduce((a, s) => a + unloaded(s).length, 0),
      loadedBundles: sites.reduce((a, s) => a + loaded(s).length, 0),
      loadedSites: sites.filter((s) => loaded(s).length).length,
      pendingSites: sites.filter((s) => pendingUploads(s).length).length,
      bundlesRead: withBundles.length,
      newSites: sites.filter((s) => isNew(s, now)).length,
      unlinked: sites.filter((s) => !s.link).length,
    };
  }, [sites, now]);

  const runningTasks = useMemo(
    () =>
      sites
        .flatMap((s) => (s.detail?.tasks || []).filter(running).map((t) => ({ s, t })))
        .sort((a, b) => Date.parse(b.t.startedAt || "0") - Date.parse(a.t.startedAt || "0")),
    [sites]
  );
  const dmTasks = useMemo(() => sites.filter((s) => dmRunning(s).length), [sites]);
  const waitingList = useMemo(() => sites.flatMap((s) => waiting(s).map((d) => ({ s, d }))), [sites]);
  const recent = useMemo(
    () =>
      sites
        .flatMap((s) => (s.detail?.processed || []).filter((d) => d.processedAt && now - Date.parse(d.processedAt) < 7 * DAY).map((d) => ({ s, d })))
        .sort((a, b) => Date.parse(b.d.processedAt!) - Date.parse(a.d.processedAt!)),
    [sites, now]
  );
  const pendingList = useMemo(() => sites.flatMap((s) => pendingUploads(s).map((u) => ({ s, u }))), [sites]);
  const newSites = useMemo(() => sites.filter((s) => isNew(s, now)), [sites, now]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sites
      .filter((s) => {
        if (filter === "busy" && !busy(s)) return false;
        if (filter === "waiting" && !waiting(s).length) return false;
        if (filter === "pending" && !pendingUploads(s).length) return false;
        if (filter === "unloaded" && !unloaded(s).length) return false;
        if (filter === "unpublished" && s.lastPublished) return false;
        if (filter === "new" && !isNew(s, now)) return false;
        if (filter === "unlinked" && s.link) return false;
        if (!q) return true;
        return [s.name, s.description, s.link?.no, s.link?.name, s.link?.client].some((x) => x && x.toLowerCase().includes(q));
      })
      .sort((a, b) => Number(busy(b)) - Number(busy(a)) || lastActivity(b) - lastActivity(a));
  }, [sites, filter, search, now]);

  async function refreshNow() {
    setAsked(true);
    await authFetch("/api/ivion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "refresh" }) });
    load();
  }

  async function saveLink(site: string, no: string | null) {
    await authFetch("/api/ivion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "link", site, no }) });
    setLinking(null);
    load();
  }

  const inst = data?.instance;
  const lastFull = data?.scan?.kind === "full" ? data.scan.finishedAt : null;
  const subtitle = data?.sitesReadAt ? (
    <>
      Read from IVION by SyncHub every hour, and every 5 minutes for sites that are processing.{" "}
      {lastFull ? `Last full read ${ago(lastFull, now)}.` : "First full read in progress."}
    </>
  ) : (
    "Waiting for SyncHub's first read of IVION."
  );

  return (
    <PageShell
      title="IVION"
      subtitle={subtitle}
      action={
        <Button onClick={refreshNow} disabled={asked || !!data?.refreshAt}>
          <RefreshCw size={15} />
          {asked || data?.refreshAt ? "Refresh asked" : "Refresh now"}
        </Button>
      }
    >
      {error && <p className="mb-4 rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-4 py-3 text-sm text-[var(--red)]">{error}</p>}

      {scanning && data?.scan && (
        <div role="status" className="mb-4 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/[0.06] px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
            <span className="font-medium">SyncHub is reading IVION</span>
            <span className="num text-xs text-[var(--muted)]">
              {data.scan.done || 0} of {data.scan.total || "?"} sites · started {ago(data.scan.startedAt, now)}
            </span>
          </div>
          <Bar pct={data.scan.total ? ((data.scan.done || 0) / data.scan.total) * 100 : 0} tone="accent" />
        </div>
      )}

      {data && !sites.length && (
        <Panel>
          <EmptyState title="No IVION data yet.">
            Update SyncHub to 0.9.0 on the SyncHub page and keep IVION signed in in Chrome. SyncHub reads every site in a
            small IVION window; the first full read takes about half an hour.
          </EmptyState>
        </Panel>
      )}

      {sites.length > 0 && (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Card title="Sites" value={k.total} accent="blue" hint={k.newSites ? `${k.newSites} new today` : undefined} />
            <Card title="Published" value={k.published} accent="green" hint={`${k.unpublished} never published`} />
            <Card title="Processing now" value={k.busy} accent={k.busy ? "amber" : "neutral"} hint={k.busy ? "followed every 5 min" : undefined} />
            <Card title="Waiting to be processed" value={pendingList.length} accent={pendingList.length ? "red" : "neutral"} hint={waitingList.length ? `${waitingList.length} processed, not added` : k.pendingSites ? `${k.pendingSites} sites` : undefined} />
            <Card title="Bundles loaded" value={k.loadedBundles} accent="green" hint={`${k.loadedSites} sites · ${k.unloadedBundles} unloaded`} />
            <Card title="Not linked to Tijori" value={k.unlinked} accent={k.unlinked ? "red" : "neutral"} />
          </div>

          {inst && (inst.storage || inst.balance || inst.panoramas) && (
            <Panel className="mb-5 grid gap-4 p-4 md:grid-cols-3">
              {inst.storage && <Meter label="Cloud storage" text={`${inst.storage.used} of ${inst.storage.total}`} pct={pctOf(inst.storage.used, inst.storage.total)} />}
              {inst.balance && (
                <Meter label="Processing balance used" text={`${num(inst.balance.used)} of ${num(inst.balance.total)} units`} pct={(inst.balance.used / inst.balance.total) * 100} warnAt={95} />
              )}
              {inst.panoramas && <Meter label="Panoramas" text={`${num(inst.panoramas.used)} of ${num(inst.panoramas.total)}`} pct={(inst.panoramas.used / inst.panoramas.total) * 100} />}
            </Panel>
          )}

          <div className="mb-5 grid gap-4 xl:grid-cols-2">
            <Section title="Processing now" count={runningTasks.length + dmTasks.length} empty="Nothing is processing in IVION.">
              {runningTasks.map(({ s, t }) => (
                <div key={s.name + t.name} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <SiteName s={s} />
                    <Pill tone="amber">{t.status}</Pill>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[var(--muted)]">
                    {t.name} · {t.datasets ?? "?"} datasets{t.size ? ` · ${t.size}` : ""} · started {when(t.startedAt)}
                  </p>
                  <Bar pct={t.percent ?? null} tone="amber" label={t.percent != null ? `${Math.round(t.percent)}%` : t.duration || "running"} />
                </div>
              ))}
              {dmTasks.map((s) => (
                <div key={"dm" + s.name} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <SiteName s={s} />
                    <Pill tone="blue">Dataset management</Pill>
                  </div>
                  <ul className="mt-1 space-y-0.5 text-xs text-[var(--muted)]">
                    {dmRunning(s).slice(0, 6).map((x, i) => (
                      <li key={i} className="truncate">{dmText(x)}</li>
                    ))}
                  </ul>
                  <Bar pct={pctIn(dmRunning(s).join(" "))} tone="accent" />
                </div>
              ))}
            </Section>

            <Section title="Uploaded, not processed yet" count={pendingList.length} empty="Every uploaded dataset has been processed.">
              <Grouped
                rows={pendingList.map(({ s, u }) => ({ s, key: u.name, at: u.recordedAt, isNew: fresh(u.firstSeen, now), panoramas: Number(u.panoramas) || 0 }))}
                id="up"
                open={openGroup}
                setOpen={setOpenGroup}
                render={(r) => {
                  const u = pendingUploads(r.s).find((x) => x.name === r.key)!;
                  return (
                    <DatasetLine name={u.name} isNew={r.isNew} pill={<Pill tone="amber">{u.status || "Not processed"}</Pill>}>
                      recorded {when(u.recordedAt)}
                      {u.panoramas ? ` · ${u.panoramas} panoramas` : ""}
                      {u.size ? ` · ${u.size}` : ""}
                    </DatasetLine>
                  );
                }}
              />
            </Section>

            <Section title="Processed, not in dataset management yet" count={waitingList.length} empty="Every processed dataset has been added.">
              <Grouped
                rows={waitingList.map(({ s, d }) => ({ s, key: d.name, at: d.processedAt, isNew: fresh(d.firstSeen, now), panoramas: Number(d.panoramas) || 0 }))}
                id="wait"
                open={openGroup}
                setOpen={setOpenGroup}
                render={(r) => {
                  const d = waiting(r.s).find((x) => x.name === r.key)!;
                  return (
                    <DatasetLine name={d.name} isNew={r.isNew} pill={<Pill tone="red">{d.status}</Pill>}>
                      recorded {capWhen(d.capturedAt)} · processed {when(d.processedAt)}
                      {d.panoramas ? ` · ${d.panoramas} panoramas` : ""}
                      {d.size ? ` · ${d.size}` : ""}
                    </DatasetLine>
                  );
                }}
              />
            </Section>

            <Section title="Recently processed (7 days)" count={recent.length} empty="Nothing processed in the last 7 days.">
              <Grouped
                rows={recent.map(({ s, d }) => ({ s, key: d.name, at: d.processedAt, isNew: fresh(d.firstSeen, now), panoramas: Number(d.panoramas) || 0 }))}
                id="recent"
                open={openGroup}
                setOpen={setOpenGroup}
                render={(r) => {
                  const d = (r.s.detail?.processed || []).find((x) => x.name === r.key)!;
                  return (
                    <DatasetLine name={d.name} isNew={r.isNew} pill={<Pill tone={d.status === "ADDED" ? "green" : "red"}>{d.status === "ADDED" ? "Added" : d.status}</Pill>}>
                      recorded {capWhen(d.capturedAt)} · processed {when(d.processedAt)}
                      {d.panoramas ? ` · ${d.panoramas} panoramas` : ""}
                      {d.size ? ` · ${d.size}` : ""}
                    </DatasetLine>
                  );
                }}
              />
            </Section>

            <Section title="New sites (last 24 h)" count={newSites.length} empty="No new sites since the last day.">
              {newSites.map((s) => (
                <Row key={s.name} s={s} line={s.description || "No description"} right={<span className="text-xs text-[var(--muted)]">{ago(s.firstSeen, now)}</span>} />
              ))}
            </Section>
          </div>

          <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <ChipRow>
              <Chip active={filter === "all"} onClick={() => setFilter("all")} count={k.total}>All sites</Chip>
              <Chip active={filter === "busy"} onClick={() => setFilter("busy")} count={k.busy}>Processing</Chip>
              <Chip active={filter === "pending"} onClick={() => setFilter("pending")} count={k.pendingSites} tone="red">Waiting to be processed</Chip>
              <Chip active={filter === "waiting"} onClick={() => setFilter("waiting")} count={k.waiting} tone="red">Waiting to be added</Chip>
              <Chip active={filter === "unloaded"} onClick={() => setFilter("unloaded")} count={k.unloadedSites}>Unloaded bundles</Chip>
              <Chip active={filter === "unpublished"} onClick={() => setFilter("unpublished")} count={k.unpublished}>Never published</Chip>
              <Chip active={filter === "new"} onClick={() => setFilter("new")} count={k.newSites}>New</Chip>
              <Chip active={filter === "unlinked"} onClick={() => setFilter("unlinked")} count={k.unlinked} tone="red">Not linked</Chip>
            </ChipRow>
            <SearchBox value={search} onChange={setSearch} placeholder="Search site or project" />
          </div>

          <Panel className="overflow-hidden">
            <div className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,2fr)_9rem_9rem_8rem] gap-4 border-b border-[var(--border)] px-4 py-2.5 text-xs text-[var(--faint)] lg:grid">
              <span>IVION site</span>
              <span>Tijori project</span>
              <span>Last published</span>
              <span>Last processed</span>
              <span>Bundles</span>
            </div>
            {!shown.length && <EmptyState title="No sites match." />}
            {shown.map((s) => {
              const d = s.detail;
              const lastProc = (d?.processed || []).map((x) => x.processedAt).filter(Boolean).sort().pop();
              const ub = unloaded(s).length;
              const isOpen = open === s.name;
              return (
                <div key={s.name} className="border-b border-[var(--border)] last:border-0">
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : s.name)}
                    aria-expanded={isOpen}
                    className="grid w-full grid-cols-1 gap-1 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-2)] lg:grid-cols-[minmax(0,2.2fr)_minmax(0,2fr)_9rem_9rem_8rem] lg:items-center lg:gap-4"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {isOpen ? <ChevronDown size={15} className="shrink-0 text-[var(--faint)]" /> : <ChevronRight size={15} className="shrink-0 text-[var(--faint)]" />}
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{s.name}</span>
                        {s.description && <span className="block truncate text-xs text-[var(--muted)]">{s.description}</span>}
                      </span>
                      {busy(s) && <Pill tone="amber">Processing</Pill>}
                      {isNew(s, now) ? (
                        <Pill tone="blue">New site</Pill>
                      ) : freshData(s, now) ? (
                        <Pill tone="blue">New data</Pill>
                      ) : null}
                    </span>
                    <span className="min-w-0 pl-6 text-sm lg:pl-0">
                      <LinkText link={s.link} />
                    </span>
                    <span className="pl-6 text-xs text-[var(--muted)] lg:pl-0">
                      <span className="lg:hidden">Published </span>
                      {s.lastPublished ? when(s.lastPublished) : <span className="text-[var(--faint)]">Never</span>}
                    </span>
                    <span className="pl-6 text-xs text-[var(--muted)] lg:pl-0">
                      <span className="lg:hidden">Processed </span>
                      {when(lastProc)}
                    </span>
                    <span className="pl-6 lg:pl-0">
                      {!d?.bundles ? (
                        <span className="text-xs text-[var(--faint)]">not read yet</span>
                      ) : ub ? (
                        <Pill tone="amber">{ub} unloaded</Pill>
                      ) : d.bundles.length ? (
                        <Pill tone="green">{d.bundles.length} loaded</Pill>
                      ) : (
                        <span className="text-xs text-[var(--faint)]">none</span>
                      )}
                    </span>
                  </button>
                  {isOpen && <SiteDetail s={s} now={now} onLink={() => setLinking(s)} />}
                </div>
              );
            })}
          </Panel>
          {data?.instance?.readAt && <p className="mt-3 text-xs text-[var(--faint)]">Last read from IVION {ago(data.instance.readAt, now)}.</p>}
        </>
      )}

      <LinkModal key={linking?.name || "none"} site={linking} projects={data?.projects || []} onClose={() => setLinking(null)} onSave={saveLink} />
    </PageShell>
  );
}

// Capture time written in a dataset name (the scanner's local time).
function capWhen(s?: string | null) {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function pctOf(a: string, b: string) {
  const unit = (s: string) => {
    const m = s.match(/([\d.,]+)\s*(\w+)/);
    if (!m) return 0;
    const n = Number(m[1].replace(/,/g, ""));
    const p = { KB: 1, MB: 2, GB: 3, TB: 4, PB: 5 }[m[2].toUpperCase()] ?? 0;
    return n * 1024 ** p;
  };
  const t = unit(b);
  return t ? (unit(a) / t) * 100 : 0;
}
function pctIn(s: string) {
  const m = s.match(/(\d{1,3}(?:\.\d+)?)\s?%/);
  return m ? Number(m[1]) : null;
}

function Bar({ pct, tone, label }: { pct: number | null; tone: "accent" | "amber"; label?: string }) {
  const color = tone === "amber" ? "var(--amber)" : "var(--accent)";
  return (
    <div className="mt-2 flex items-center gap-3">
      <div
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-2)]"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct ?? undefined}
      >
        {pct == null ? (
          <div className="iv-indeterminate h-full w-1/3 rounded-full" style={{ backgroundColor: color }} />
        ) : (
          <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.max(2, Math.min(100, pct))}%`, backgroundColor: color }} />
        )}
      </div>
      {label && <span className="num shrink-0 text-xs text-[var(--muted)]">{label}</span>}
      <style>{`.iv-indeterminate{animation:ivslide 1.6s ease-in-out infinite}@keyframes ivslide{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}@media (prefers-reduced-motion: reduce){.iv-indeterminate{animation:none;width:100%;opacity:.35}}`}</style>
    </div>
  );
}

function Meter({ label, text, pct, warnAt = 85 }: { label: string; text: string; pct: number; warnAt?: number }) {
  const color = pct >= warnAt ? "var(--red)" : pct >= warnAt - 15 ? "var(--amber)" : "var(--green)";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-[var(--muted)]">{label}</span>
        <span className="num text-xs">{text}</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, backgroundColor: color }} />
      </div>
    </div>
  );
}

function Section({ title, count, empty, children }: { title: string; count: number; empty: string; children: React.ReactNode }) {
  return (
    <Panel className="flex max-h-[26rem] flex-col overflow-hidden">
      <div className="flex items-baseline justify-between border-b border-[var(--border)] px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <span className="num text-xs text-[var(--muted)]">{count}</span>
      </div>
      <div className="flex-1 divide-y divide-[var(--border)] overflow-y-auto">
        {count ? children : <p className="px-4 py-6 text-sm text-[var(--faint)]">{empty}</p>}
      </div>
    </Panel>
  );
}

type GRow = { s: Site; key: string; at?: string | null; isNew: boolean; panoramas: number };

// Datasets grouped by project: one line per project, opened to list them.
function Grouped({ rows, id, open, setOpen, render }: { rows: GRow[]; id: string; open: string | null; setOpen: (v: string | null) => void; render: (r: GRow) => React.ReactNode }) {
  const groups = new Map<string, { s: Site; rows: GRow[]; latest: number }>();
  for (const r of rows) {
    const g = groups.get(r.s.name) || { s: r.s, rows: [], latest: 0 };
    g.rows.push(r);
    g.latest = Math.max(g.latest, r.at ? Date.parse(r.at) : 0);
    groups.set(r.s.name, g);
  }
  const list = [...groups.values()].sort((a, b) => b.latest - a.latest);
  return (
    <>
      {list.map((g) => {
        const k = `${id}:${g.s.name}`;
        const isOpen = open === k;
        const pano = g.rows.reduce((a, r) => a + r.panoramas, 0);
        const nNew = g.rows.filter((r) => r.isNew).length;
        const items = [...g.rows].sort((a, b) => Date.parse(b.at || "0") - Date.parse(a.at || "0"));
        return (
          <div key={k}>
            <button type="button" onClick={() => setOpen(isOpen ? null : k)} aria-expanded={isOpen} className="block w-full px-4 py-3 text-left hover:bg-[var(--surface-2)]">
              <div className="flex items-baseline justify-between gap-3">
                <span className="flex min-w-0 items-center gap-1.5">
                  {isOpen ? <ChevronDown size={14} className="shrink-0 text-[var(--faint)]" /> : <ChevronRight size={14} className="shrink-0 text-[var(--faint)]" />}
                  <SiteName s={g.s} />
                </span>
                <span className="num whitespace-nowrap text-xs text-[var(--muted)]">{g.latest ? when(new Date(g.latest).toISOString()) : "—"}</span>
              </div>
              <p className="mt-0.5 pl-5 text-xs text-[var(--muted)]">
                {g.rows.length} dataset{g.rows.length === 1 ? "" : "s"}
                {pano ? ` · ${num(pano)} panoramas` : ""}
                {nNew ? <span className="ml-2 text-[var(--accent)]">{nNew} new</span> : null}
              </p>
            </button>
            {isOpen && (
              <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)] bg-[var(--bg)]/40 pl-9 pr-4 text-xs">
                {items.map((r) => (
                  <li key={r.key} className="py-2">{render(r)}</li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </>
  );
}

function DatasetLine({ name, isNew, pill, children }: { name: string; isNew: boolean; pill: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <div className="flex justify-between gap-2">
        <span className="truncate" title={name}>{name}</span>
        <span className="flex shrink-0 gap-1">
          {isNew && <Pill tone="blue">New</Pill>}
          {pill}
        </span>
      </div>
      <span className="text-[var(--faint)]">{children}</span>
    </>
  );
}

function SiteName({ s }: { s: Site }) {
  return (
    <span className="min-w-0 truncate text-sm font-medium">
      {s.link ? <span className="num mr-1.5 text-[var(--accent)]">P{s.link.no}</span> : null}
      {s.link?.name || s.name}
      {s.link?.name && s.link.name !== s.name && <span className="ml-1.5 text-xs font-normal text-[var(--faint)]">IVION: {s.name}</span>}
    </span>
  );
}

function Row({ s, line, sub, right }: { s: Site; line: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <SiteName s={s} />
        {right}
      </div>
      <p className="mt-0.5 truncate text-xs text-[var(--muted)]" title={line}>{line}</p>
      {sub && <p className="truncate text-xs text-[var(--faint)]">{sub}</p>}
    </div>
  );
}

const HOW: Record<NonNullable<Link>["how"], string> = {
  you: "linked by you",
  number: "project number in IVION",
  dataset: "project number in dataset names",
  code: "site code",
  name: "name / address match",
};

function LinkText({ link }: { link: Link }) {
  if (!link) return <span className="text-xs text-[var(--red)]">Not linked</span>;
  return (
    <span className="flex min-w-0 items-center gap-1.5" title={`${HOW[link.how]}${link.sure ? "" : " — please check"}`}>
      <span className="num shrink-0 text-[var(--accent)]">P{link.no}</span>
      <span className="truncate">{link.name || "Not in Tijori"}</span>
      {!link.sure && <Pill tone="amber">check</Pill>}
    </span>
  );
}

type Ev = { at: number; label: string; sub?: string; isNew?: boolean; tone: "blue" | "amber" | "green" | "neutral" };

// What happened on a site, newest first: recordings uploaded, processing
// started, datasets processed, published.
function activity(s: Site, now: number): Ev[] {
  const d = s.detail;
  const ev: Ev[] = [];
  if (s.lastPublished) ev.push({ at: Date.parse(s.lastPublished), label: "Published", tone: "green" });
  const byDay = new Map<string, Upload[]>();
  for (const u of d?.uploads || []) if (u.recordedAt) {
    const k = u.recordedAt.slice(0, 10);
    byDay.set(k, [...(byDay.get(k) || []), u]);
  }
  for (const list of byDay.values()) {
    const at = Math.max(...list.map((u) => Date.parse(u.recordedAt!)));
    const pending = list.filter((u) => !u.processed).length;
    ev.push({ at, label: `Recorded ${list.length} dataset${list.length === 1 ? "" : "s"}`, sub: pending ? `${pending} not processed yet` : undefined, isNew: list.some((u) => fresh(u.firstSeen, now)), tone: pending ? "amber" : "neutral" });
  }
  for (const t of d?.tasks || []) if (t.startedAt)
    ev.push({ at: Date.parse(t.startedAt), label: `Processing started (${t.datasets ?? "?"} datasets)`, sub: `${t.status}${t.duration ? `, ${t.duration}` : ""}`, isNew: fresh(t.firstSeen, now), tone: running(t) ? "amber" : "neutral" });
  for (const b of batches(d?.processed || []))
    ev.push({ at: Date.parse(b.at), label: `Processed ${b.items.length} dataset${b.items.length === 1 ? "" : "s"}`, sub: b.items.every((x) => x.status === "ADDED") ? "added to dataset management" : "not all added yet", isNew: b.items.some((x) => fresh(x.firstSeen, now)), tone: "blue" });
  return ev.filter((e) => Number.isFinite(e.at)).sort((a, b) => b.at - a.at);
}

// Datasets processed within an hour of each other belong to one run.
function batches(list: Dataset[]) {
  const sorted = [...list].sort((a, b) => Date.parse(b.processedAt || "0") - Date.parse(a.processedAt || "0"));
  const out: { at: string; items: Dataset[] }[] = [];
  for (const p of sorted) {
    const last = out[out.length - 1];
    const t = Date.parse(p.processedAt || "0");
    const lastT = last ? Date.parse(last.items[last.items.length - 1].processedAt || "0") : NaN;
    if (last && Math.abs(lastT - t) <= 3600000) last.items.push(p);
    else out.push({ at: p.processedAt || "", items: [p] });
  }
  return out;
}

const DOT = { blue: "var(--accent)", amber: "var(--amber)", green: "var(--green)", neutral: "var(--faint)" };

function SiteDetail({ s, now, onLink }: { s: Site; now: number; onLink: () => void }) {
  const d = s.detail;
  const ev = d ? activity(s, now) : [];
  return (
    <div className="space-y-4 bg-[var(--bg)]/40 px-4 pb-4 pt-1 lg:pl-10">
      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
        <span>
          Tijori: <LinkInline link={s.link} />
        </span>
        <button type="button" onClick={onLink} className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 hover:border-[var(--accent)]/60">
          <Link2 size={12} /> {s.link ? "Change link" : "Link to a project"}
        </button>
        <a href={siteUrl(s)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 hover:border-[var(--accent)]/60">
          <ExternalLink size={12} /> Open in IVION
        </a>
        {d && <span className="text-[var(--faint)]">read {ago(d.readAt, now)}</span>}
        {d?.error && <span className="text-[var(--red)]">Last read: {d.error}</span>}
      </div>
      {!d ? (
        <p className="text-sm text-[var(--faint)]">Not read yet; it comes in the next full read.</p>
      ) : (
        <>
          {ev.length > 0 && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
              <h3 className="mb-2 text-xs font-medium text-[var(--faint)]">Activity</h3>
              <ol className="flex gap-0 overflow-x-auto pb-1">
                {ev.slice(0, 10).map((e, i) => (
                  <li key={i} className="relative min-w-[11rem] shrink-0 pr-4 text-xs">
                    <div className="mb-1.5 flex items-center">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: DOT[e.tone] }} />
                      {i < Math.min(ev.length, 10) - 1 && <span className="ml-1 h-px flex-1 bg-[var(--border)]" />}
                    </div>
                    <p className="num text-[var(--muted)]">{when(new Date(e.at).toISOString())}</p>
                    <p className="text-[var(--text)]">
                      {e.label} {e.isNew && <span className="text-[var(--accent)]">· new</span>}
                    </p>
                    {e.sub && <p className="text-[var(--faint)]">{e.sub}</p>}
                  </li>
                ))}
              </ol>
            </div>
          )}
          <div className="grid gap-4 xl:grid-cols-2 2xl:grid-cols-4">
            <Mini title={`Uploaded data${d.uploadsTotal && d.uploads && d.uploadsTotal > d.uploads.length ? ` (latest ${d.uploads.length} of ${d.uploadsTotal})` : ""}`} empty={d.uploads ? "No uploaded data." : "Read from the next SyncHub round."}>
              {[...(d.uploads || [])]
                .sort((a, b) => Date.parse(b.recordedAt || "0") - Date.parse(a.recordedAt || "0"))
                .map((u) => (
                  <li key={u.name} className="py-1.5">
                    <div className="flex justify-between gap-2">
                      <span className="truncate" title={u.name}>{u.name}</span>
                      <span className="flex shrink-0 gap-1">
                        {fresh(u.firstSeen, now) && <Pill tone="blue">New</Pill>}
                        <Pill tone={u.processed ? "green" : "amber"}>{u.processed ? "Processed" : u.status || "Not processed"}</Pill>
                      </span>
                    </div>
                    <span className="text-[var(--faint)]">
                      recorded {when(u.recordedAt)}
                      {u.panoramas ? ` · ${u.panoramas} panoramas` : ""}
                      {u.size ? ` · ${u.size}` : ""}
                    </span>
                  </li>
                ))}
            </Mini>
            <Mini title="Processing tasks" empty="No processing tasks.">
              {d.tasks.map((t) => (
                <li key={t.name} className="py-1.5">
                  <div className="flex justify-between gap-2">
                    <span className="truncate">{t.name}</span>
                    <span className="flex shrink-0 gap-1">
                      {fresh(t.firstSeen, now) && <Pill tone="blue">New</Pill>}
                      <Pill tone={running(t) ? "amber" : t.status === "FINISHED" ? "green" : "red"}>{t.status}</Pill>
                    </span>
                  </div>
                  <span className="text-[var(--faint)]">
                    started {when(t.startedAt)}
                    {t.duration ? `, ${t.duration}` : ""} · {t.datasets ?? "?"} datasets{t.failed ? `, ${t.failed} failed` : ""}
                    {t.units ? ` · ${t.units} units` : ""}
                  </span>
                  {running(t) && <Bar pct={t.percent ?? null} tone="amber" label={t.percent != null ? `${Math.round(t.percent)}%` : undefined} />}
                </li>
              ))}
            </Mini>
            <Mini title={`Processed data${d.processedTotal && d.processedTotal > d.processed.length ? ` (latest ${d.processed.length} of ${d.processedTotal})` : ""}`} empty="No processed data.">
              {batches(d.processed).map((b) => (
                <li key={b.at} className="py-1.5">
                  <p className="mb-1 text-[var(--muted)]">
                    Processed {when(b.at)} · {b.items.length} dataset{b.items.length === 1 ? "" : "s"}
                  </p>
                  <ul className="space-y-1.5 border-l border-[var(--border)] pl-2.5">
                    {b.items.map((p) => (
                      <li key={p.name}>
                        <div className="flex justify-between gap-2">
                          <span className="truncate" title={p.name}>{p.name}</span>
                          <span className="flex shrink-0 gap-1">
                            {fresh(p.firstSeen, now) && <Pill tone="blue">New</Pill>}
                            <Pill tone={p.status === "ADDED" ? "green" : "red"}>{p.status === "ADDED" ? "Added" : p.status}</Pill>
                          </span>
                        </div>
                        <span className="text-[var(--faint)]">
                          recorded {capWhen(p.capturedAt)}
                          {p.panoramas ? ` · ${p.panoramas} panoramas` : ""}
                          {p.size ? ` · ${p.size}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </Mini>
            <Mini title="Dataset management" empty={d.bundles ? "No alignment bundles." : "Not read yet."}>
              {(d.bundles || []).map((b) => (
                <li key={b.name} className="py-1.5">
                  <div className="flex justify-between gap-2">
                    <span className="truncate" title={b.name}>{b.name}</span>
                    <Pill tone={b.loaded ? "green" : b.loaded === false ? "amber" : "neutral"}>{b.loaded ? "Loaded" : b.loaded === false ? "Unloaded" : "?"}</Pill>
                  </div>
                  <span className="text-[var(--faint)]">
                    {b.datasets} datasets · {b.maps} maps
                    {b.panoramas != null ? ` · ${b.panoramas} of ${b.panoramasTotal} panoramas` : ""}
                  </span>
                </li>
              ))}
              {!!d.unbundled && <li className="py-1.5 text-[var(--amber)]">{d.unbundled} datasets without a bundle</li>}
              {(d.bundleTasks || []).map((x, i) => {
                const done = DM_DONE.test(x);
                const failed = DM_FAILED.test(x);
                return (
                  <li key={"t" + i} className="flex justify-between gap-2 py-1.5">
                    <span className="truncate text-[var(--muted)]" title={dmText(x)}>{dmText(x)}</span>
                    <Pill tone={failed ? "red" : done ? "green" : "amber"}>{failed ? "Failed" : done ? "Done" : "Running"}</Pill>
                  </li>
                );
              })}
            </Mini>
          </div>
        </>
      )}
    </div>
  );
}

function LinkInline({ link }: { link: Link }) {
  if (!link) return <span className="text-[var(--red)]">not linked</span>;
  return (
    <span className="text-[var(--text)]">
      P{link.no} {link.name} <span className="text-[var(--faint)]">({HOW[link.how]}{link.sure ? "" : ", please check"})</span>
    </span>
  );
}

function Mini({ title, empty, children }: { title: string; empty: string; children: React.ReactNode }) {
  const items = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
  return (
    <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
      <h3 className="mb-1 text-xs font-medium text-[var(--faint)]">{title}</h3>
      {items.length ? <ul className="divide-y divide-[var(--border)] text-xs">{children}</ul> : <p className="text-xs text-[var(--faint)]">{empty}</p>}
    </div>
  );
}

function LinkModal({
  site,
  projects,
  onClose,
  onSave,
}: {
  site: Site | null;
  projects: { no: string; name?: string; client?: string }[];
  onClose: () => void;
  onSave: (site: string, no: string | null) => void;
}) {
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
      footer={
        site.link?.how === "you" ? (
          <Button onClick={() => onSave(site.name, null)}>Remove my link</Button>
        ) : undefined
      }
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
