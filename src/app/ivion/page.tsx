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

type Task = { name: string; startedAt?: string | null; started?: string; duration?: string | null; status: string; datasets?: number; failed?: number; size?: string; area?: string; units?: string; percent?: number | null };
type Dataset = { name: string; status: string; processedAt?: string | null; panoramas?: number; area?: string; size?: string; units?: string };
type Bundle = { name: string; loaded: boolean | null; datasets?: number; maps?: number; panoramas?: number | null; panoramasTotal?: number | null };
type Detail = { id?: string | null; readAt: string; tasks: Task[]; processed: Dataset[]; processedTotal?: number; bundles?: Bundle[] | null; unbundled?: number; bundleTasks?: string[]; error?: string | null };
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
const running = (t: Task) => !!t.status && !DONE.test(t.status);
const siteUrl = (s: Site) => (s.detail?.id ? `${IVION}/?site=${s.detail.id}` : IVION);
const busy = (s: Site) => (s.detail?.tasks || []).some(running) || (s.detail?.bundleTasks || []).length > 0;
const unloaded = (s: Site) => (s.detail?.bundles || []).filter((b) => b.loaded === false);
const waiting = (s: Site) => (s.detail?.processed || []).filter((d) => d.status && d.status !== "ADDED");
const isNew = (s: Site, now: number) => s.firstSeen !== "initial" && now - Date.parse(s.firstSeen) < DAY;
const lastActivity = (s: Site) => {
  const t = [s.lastPublished, ...(s.detail?.tasks || []).map((x) => x.startedAt), ...(s.detail?.processed || []).map((x) => x.processedAt)]
    .filter(Boolean)
    .map((x) => Date.parse(x as string));
  return t.length ? Math.max(...t) : 0;
};

type Filter = "all" | "busy" | "waiting" | "unloaded" | "unpublished" | "new" | "unlinked";

export default function IvionPage() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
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
  const dmTasks = useMemo(() => sites.filter((s) => (s.detail?.bundleTasks || []).length), [sites]);
  const waitingList = useMemo(() => sites.flatMap((s) => waiting(s).map((d) => ({ s, d }))), [sites]);
  const recent = useMemo(
    () =>
      sites
        .flatMap((s) => (s.detail?.processed || []).filter((d) => d.processedAt && now - Date.parse(d.processedAt) < 7 * DAY).map((d) => ({ s, d })))
        .sort((a, b) => Date.parse(b.d.processedAt!) - Date.parse(a.d.processedAt!)),
    [sites, now]
  );
  const newSites = useMemo(() => sites.filter((s) => isNew(s, now)), [sites, now]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sites
      .filter((s) => {
        if (filter === "busy" && !busy(s)) return false;
        if (filter === "waiting" && !waiting(s).length) return false;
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
            <Card title="Waiting to be added" value={waitingList.length} accent={waitingList.length ? "red" : "neutral"} hint={k.waiting ? `${k.waiting} sites` : undefined} />
            <Card title="Unloaded bundles" value={k.unloadedBundles} accent={k.unloadedBundles ? "amber" : "neutral"} hint={`${k.unloadedSites} sites · ${k.bundlesRead} read`} />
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
                    {(s.detail?.bundleTasks || []).slice(0, 6).map((x, i) => (
                      <li key={i} className="truncate">{x}</li>
                    ))}
                  </ul>
                  <Bar pct={pctIn((s.detail?.bundleTasks || []).join(" "))} tone="accent" />
                </div>
              ))}
            </Section>

            <Section title="Processed, not in dataset management yet" count={waitingList.length} empty="Every processed dataset has been added.">
              {waitingList.map(({ s, d }) => (
                <Row key={s.name + d.name} s={s} line={d.name} right={<Pill tone="red">{d.status}</Pill>} sub={`processed ${when(d.processedAt)}${d.panoramas ? ` · ${d.panoramas} panoramas` : ""}${d.size ? ` · ${d.size}` : ""}`} />
              ))}
            </Section>

            <Section title="Recently processed (7 days)" count={recent.length} empty="Nothing processed in the last 7 days.">
              {recent.slice(0, 40).map(({ s, d }) => (
                <Row key={s.name + d.name} s={s} line={d.name} right={<span className="num whitespace-nowrap text-xs text-[var(--muted)]">{when(d.processedAt)}</span>} sub={[d.panoramas && `${d.panoramas} panoramas`, d.area, d.size, d.status === "ADDED" ? "added" : d.status].filter(Boolean).join(" · ")} />
              ))}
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
                      {isNew(s, now) && <Pill tone="blue">New</Pill>}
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
                  {isOpen && <SiteDetail s={s} onLink={() => setLinking(s)} />}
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

function SiteDetail({ s, onLink }: { s: Site; onLink: () => void }) {
  const d = s.detail;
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
        {d && <span className="text-[var(--faint)]">read {ago(d.readAt)}</span>}
        {d?.error && <span className="text-[var(--red)]">Last read: {d.error}</span>}
      </div>
      {!d ? (
        <p className="text-sm text-[var(--faint)]">Not read yet; it comes in the next full read.</p>
      ) : (
        <div className="grid gap-4 xl:grid-cols-3">
          <Mini title="Processing tasks" empty="No processing tasks.">
            {d.tasks.map((t) => (
              <li key={t.name} className="py-1.5">
                <div className="flex justify-between gap-2">
                  <span className="truncate">{t.name}</span>
                  <Pill tone={running(t) ? "amber" : t.status === "FINISHED" ? "green" : "red"}>{t.status}</Pill>
                </div>
                <span className="text-[var(--faint)]">
                  {when(t.startedAt)}
                  {t.duration ? `, ${t.duration}` : ""} · {t.datasets ?? "?"} datasets{t.failed ? `, ${t.failed} failed` : ""}
                  {t.units ? ` · ${t.units} units` : ""}
                </span>
              </li>
            ))}
          </Mini>
          <Mini title={`Processed data${d.processedTotal && d.processedTotal > d.processed.length ? ` (latest ${d.processed.length} of ${d.processedTotal})` : ""}`} empty="No processed data.">
            {d.processed.map((p) => (
              <li key={p.name} className="py-1.5">
                <div className="flex justify-between gap-2">
                  <span className="truncate" title={p.name}>{p.name}</span>
                  <Pill tone={p.status === "ADDED" ? "green" : "red"}>{p.status === "ADDED" ? "Added" : p.status}</Pill>
                </div>
                <span className="text-[var(--faint)]">
                  {when(p.processedAt)}
                  {p.panoramas ? ` · ${p.panoramas} panoramas` : ""}
                  {p.size ? ` · ${p.size}` : ""}
                </span>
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
            {(d.bundleTasks || []).map((x, i) => (
              <li key={"t" + i} className="py-1 text-[var(--amber)]">{x}</li>
            ))}
          </Mini>
        </div>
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
