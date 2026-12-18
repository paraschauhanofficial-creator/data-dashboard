"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, ChevronRight, ExternalLink, Link2, RefreshCw } from "lucide-react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import Pill from "@/components/ui/Pill";
import { PageShell, Panel, EmptyState } from "@/components/ui/Page";
import { Chip, ChipRow, SearchBox, Select, inputClass } from "@/components/ui/Controls";
import { authFetch } from "@/lib/auth-fetch";
import SubTabs from "@/components/ui/SubTabs";

// Live view of NavVis IVION, read by SyncHub (6, 9, 12 and 17 h IST) through your own
// signed-in browser (sites with something processing every 5 minutes).
//
// The life of a scan:  uploading → ready to process → processing → processed
// → added to dataset management → bundled and aligned (published, nothing
// running) → cropped & downloaded, CERQA tour live, backed up on NAS → unload.

const IVION = "https://bimstream.iv.navvis.com";
const DONE = /^(FINISHED|FAILED|CANCEL+ED|ABORTED|ERROR|DONE|COMPLETED|SUCCESS|STOPPED)$/;

type Task = { firstSeen?: string | null; name: string; startedAt?: string | null; started?: string; duration?: string | null; status: string; datasets?: number; failed?: number; size?: string; area?: string; units?: string; percent?: number | null; datasetNames?: string[] };
type Dataset = { firstSeen?: string | null; capturedAt?: string | null; name: string; status: string; processedAt?: string | null; panoramas?: number; area?: string; size?: string; units?: string };
type Bundle = { name: string; loaded: boolean | null; datasets?: number; maps?: number; panoramas?: number | null; panoramasTotal?: number | null };
type Upload = { name: string; status: string; recordedAt?: string | null; panoramas?: number; area?: string; size?: string; firstSeen?: string | null; processed?: boolean };
type Detail = { id?: string | null; readAt: string; tasks: Task[]; processed: Dataset[]; processedTotal?: number; uploads?: Upload[]; uploadsTotal?: number; bundles?: Bundle[] | null; unbundled?: number; unbundledNames?: string[]; unbundledLoaded?: Record<string, boolean | null>; bundleTasks?: string[]; error?: string | null };
type Link = { no: string; name?: string; client?: string; how: "you" | "number" | "dataset" | "code" | "name"; sure: boolean } | null;
type Rec = {
  key: string;
  name: string;
  recordedAt?: string | null;
  firstSeen: string;
  uploadStatus?: string | null;
  uploadedSeen?: string | null;
  uploadCompleteAt?: string | null;
  processedAt?: string | null;
  processedSeen?: string | null;
  status?: string | null;
  addedSeen?: string | null;
  panoramas?: number;
  area?: string;
  size?: string;
  lastSeen: string;
  gone?: string | null;
};
type Handover = { cropped?: string | null; cerqa?: string | null; nas?: string | null };
type Site = { name: string; description?: string | null; lastPublished?: string | null; lastPublishedText?: string | null; firstSeen: string; detail: Detail | null; link: Link; ledger: Rec[]; handover: Handover };
type Usage = {
  readAt: string;
  plan?: string | null;
  instanceStorage?: string | null;
  panoramas?: { used: number; total: number } | null;
  users?: { used: number; total: number } | null;
  sites: Record<string, { panoramas: number; storage: string }>;
  error?: string | null;
};
type Data = {
  sitesReadAt?: string;
  scan: { startedAt?: string; finishedAt?: string; done?: number; total?: number; kind?: string } | null;
  refreshAt?: string | null;
  instance: { storage?: { used: string; total: string }; balance?: { used: number; total: number }; panoramas?: { used: number; total: number }; readAt?: string } | null;
  sites: Site[];
  usage: Usage | null;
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
// Dates always say the year when it isn't this year ("Aug 27, 2025, 11:45 PM").
const when = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString("en-US", { month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit" });
};
// The date each step of the flow goes by: uploaded = first seen in IVION's
// upload list; ready = when its upload was seen complete; processed = IVION's
// own "Processed at". Records from before tracking began have no real date.
const realSeen = (iso?: string | null) => (iso && iso !== "initial" ? iso : null);
const upAt = (r: Rec) => (r.firstSeen === "initial" ? null : realSeen(r.uploadedSeen));
const readyAt = (r: Rec) => realSeen(r.uploadCompleteAt) || upAt(r);
const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
// Dataset management's Task manager keeps finished jobs; they start with IVION's icon name.
const DM_DONE = /^(check_circle|check|done|task_alt|error|cancel|highlight_off|block)\w*\b/i;
const DM_FAILED = /^(error|cancel|highlight_off|block)/i;
const dmRunning = (s: Site) => (s.detail?.bundleTasks || []).filter((x) => !DM_DONE.test(x));
const dmText = (x: string) => x.replace(/^[a-z_]+\s+/, "");
const running = (t: Task) => !!t.status && !DONE.test(t.status);
const isAdded = (status?: string | null) => !!status && status.startsWith("ADDED");
const siteUrl = (s: Site) => (s.detail?.id ? `${IVION}/?site=${s.detail.id}` : IVION);
const busy = (s: Site) => (s.detail?.tasks || []).some(running) || dmRunning(s).length > 0;
const unloaded = (s: Site) => (s.detail?.bundles || []).filter((b) => b.loaded === false);
const loaded = (s: Site) => (s.detail?.bundles || []).filter((b) => b.loaded === true);
const loadedPanos = (s: Site) => loaded(s).reduce((a, b) => a + (b.panoramas || 0), 0);
// Appeared since SyncHub started watching, within the last day.
const fresh = (firstSeen: string | null | undefined, now: number) => !!firstSeen && firstSeen !== "initial" && now - Date.parse(firstSeen) < DAY;
const freshData = (s: Site, now: number) => s.ledger.some((r) => fresh(r.firstSeen, now)) || (s.detail?.tasks || []).some((x) => fresh(x.firstSeen, now));
const isNew = (s: Site, now: number) => s.firstSeen !== "initial" && now - Date.parse(s.firstSeen) < DAY;
const gb = (size?: string) => {
  const m = (size || "").match(/([\d.,]+)\s*(KB|MB|GB|TB)/i);
  if (!m) return 0;
  return Number(m[1].replace(/,/g, "")) * ({ KB: 1 / 1048576, MB: 1 / 1024, GB: 1, TB: 1024 } as Record<string, number>)[m[2].toUpperCase()];
};
const fmtGb = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(2)} TB` : `${n.toFixed(n < 10 ? 2 : 1)} GB`);

// ---- stages ----------------------------------------------------------------

// One scan from upload to bundle:
//  uploading → ready for processing (uploaded, in no processing task) →
//  processing (in a running task) → processed (ready to download and to add)
//  → in dataset management without a bundle (ready for alignment) → in a bundle.
// "Processed earlier": it was in a finished task but its processed data was
// deleted to save space.
type DStage = "uploading" | "failed" | "ready" | "processing" | "processed" | "dm" | "bundled" | "added" | "earlier";
const D_LABEL: Record<DStage, string> = {
  uploading: "Uploading / validating",
  failed: "Upload failed",
  ready: "Ready for processing",
  processing: "Processing",
  processed: "Ready to download & align",
  dm: "Ready for alignment (no bundle)",
  bundled: "In a bundle",
  added: "In dataset management",
  earlier: "Processed earlier",
};
const D_TONE: Record<DStage, "amber" | "red" | "blue" | "green" | "neutral"> = {
  uploading: "amber",
  failed: "red",
  ready: "red",
  processing: "amber",
  processed: "blue",
  dm: "blue",
  bundled: "green",
  added: "green",
  earlier: "neutral",
};

// A scan's capture time, the one thing its names share in every IVION list.
const scanTs = (name: string) => ((name || "").match(/\d{4}-\d{2}-\d{2}_\d{2}\.\d{2}\.\d{2}/) || [])[0] || null;
// A scan is in a list when its capture time is (IVION names one scan
// differently in uploads, processing tasks, processed data and bundles).
const inList = (list: string[] | undefined, r: Rec) => {
  const k = scanTs(r.name) || scanTs(r.key);
  return !!list && !!k && list.some((n) => scanTs(n) === k);
};

function dStage(r: Rec, s: Site): DStage {
  const tasks = s.detail?.tasks || [];
  const known = tasks.some((t) => t.datasetNames); // SyncHub 0.10+ reads each task's datasets
  if (r.processedAt || r.status) {
    if (!isAdded(r.status)) return "processed";
    if (!s.detail?.unbundledNames) return "added";
    return inList(s.detail.unbundledNames, r) ? "dm" : "bundled";
  }
  const up = (r.uploadStatus || "").toUpperCase();
  if (/FAIL|ERROR|CORRUPT/.test(up)) return "failed";
  if (/INCOMPLETE|VALIDAT|UPLOADING|PENDING/.test(up)) return "uploading";
  if (known) {
    if (tasks.some((t) => running(t) && inList(t.datasetNames, r))) return "processing";
    if (tasks.some((t) => inList(t.datasetNames, r))) return "earlier";
    return "ready";
  }
  // Older reads without task contents: a task running since it was recorded.
  const rec = Date.parse(r.recordedAt || "");
  const run = tasks.filter(running);
  if (run.some((t) => !Number.isFinite(rec) || !t.startedAt || Date.parse(t.startedAt) >= rec - DAY)) return "processing";
  return "ready";
}

// Live or not, from IVION's sites usage page: panoramas counted = the bundle
// is loaded and the site is live; 0 panoramas but storage used = unloaded,
// the data is kept; nothing = empty.
type Live = "live" | "unloaded" | "empty" | "unknown";
function liveOf(s: Site, usage: Usage | null): { state: Live; panoramas: number; storage: string } {
  const u = usage?.sites[s.name];
  if (!u) return { state: "unknown", panoramas: 0, storage: "" };
  if (u.panoramas > 0) return { state: "live", ...u };
  return { state: gb(u.storage) > 0.001 ? "unloaded" : "empty", ...u };
}

type SStage = "unload" | "aligned" | "unloaded" | "direct" | "working" | "none";
const S_LABEL: Record<SStage, string> = {
  unload: "Ready to unload",
  aligned: "Aligned, ready for CERQA",
  unloaded: "Unloaded",
  direct: "Loaded directly",
  working: "In progress",
  none: "No bundle",
};

// Aligned = a bundle is loaded, the site is published (after its newest added
// data) and nothing is processing. Ready to unload = also cropped and
// downloaded, CERQA tour live and backed up on NAS (ticked by you).
function sStage(s: Site): SStage {
  const b = s.detail?.bundles;
  if (!b) return "none";
  const live = s.ledger.filter((r) => !r.gone);
  const latestAdded = Math.max(0, ...live.filter((r) => isAdded(r.status)).map((r) => Date.parse(r.processedAt || "") || 0));
  const published = !!s.lastPublished && Date.parse(s.lastPublished) >= latestAdded;
  const open = live.some((r) => !["added", "bundled", "earlier"].includes(dStage(r, s)));
  if (loaded(s).length) {
    const h = s.handover || {};
    if (!busy(s) && published && !open) return h.cropped && h.cerqa && h.nas ? "unload" : "aligned";
    if (!s.ledger.length) return "direct";
    return "working";
  }
  if (b.length) return "unloaded";
  return s.ledger.length ? "working" : "none";
}

type Filter = "all" | DStage | "aligned" | "unload" | "unloaded" | "live" | "empty" | "direct" | "unpublished" | "new" | "unlinked";

export default function IvionPage() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [client, setClient] = useState("");
  const [since, setSince] = useState("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  // The page's sub-tabs (?tab= keeps the choice in the address).
  const [ivTab, setIvTabState] = useState<IvTab>("processing");
  const setIvTab = useCallback((t: IvTab) => {
    setIvTabState(t);
    const u = new URL(window.location.href);
    u.searchParams.set("tab", t);
    window.history.replaceState(null, "", u.toString());
  }, []);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab") as IvTab | null;
    if (t && ["processing", "dm", "health", "projects"].includes(t)) {
      const x = setTimeout(() => setIvTabState(t), 0);
      return () => clearTimeout(x);
    }
  }, []);
  // Upload → processing → processed, as three tabs.
  const [flowTab, setFlowTab] = useState<FlowTab>("uploaded");
  // Dataset management: tab and period.
  const [dmTab, setDmTab] = useState<DmTab>("notLoaded");
  const [dmRange, setDmRange] = useState<"7" | "14" | "30" | "all">("all");
  // The period shown in the three tabs: 7, 14 or 30 days, or all time.
  const [taskRange, setTaskRange] = useState<"7" | "14" | "30" | "all">("all");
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

  // /ivion?site=NAME (from Time Tracking or a notification) opens that site.
  useEffect(() => {
    const site = new URLSearchParams(window.location.search).get("site");
    if (!site) return;
    const t = setTimeout(() => {
      setIvTabState("projects");
      setSearch(site);
      setOpen(site);
      setTimeout(() => document.getElementById("iv-projects")?.scrollIntoView({ behavior: "smooth", block: "start" }), 400);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => clearInterval(id);
  }, [load]);

  const sites = useMemo(() => data?.sites || [], [data]);
  const scanning = !!data?.scan && !data.scan.finishedAt && !!data.scan.startedAt && now - Date.parse(data.scan.startedAt) < 3 * 3600000;

  // Every dataset with its stage.
  const recs = useMemo(() => sites.flatMap((s) => s.ledger.filter((r) => !r.gone).map((r) => ({ s, r, st: dStage(r, s) }))), [sites]);
  const stageOf = useMemo(() => new Map(sites.map((s) => [s.name, sStage(s)])), [sites]);

  const dCount = useMemo(() => {
    const c: Record<DStage, number> = { uploading: 0, failed: 0, ready: 0, processing: 0, processed: 0, dm: 0, bundled: 0, added: 0, earlier: 0 };
    for (const x of recs) c[x.st]++;
    return c;
  }, [recs]);
  const sCount = useMemo(() => {
    const c: Record<SStage, number> = { unload: 0, aligned: 0, unloaded: 0, direct: 0, working: 0, none: 0 };
    for (const s of sites) c[stageOf.get(s.name)!]++;
    return c;
  }, [sites, stageOf]);

  const k = useMemo(
    () => ({
      total: sites.length,
      published: sites.filter((s) => s.lastPublished).length,
      newSites: sites.filter((s) => isNew(s, now)).length,
      unlinked: sites.filter((s) => !s.link).length,
      loadedBundles: sites.reduce((a, s) => a + loaded(s).length, 0),
      bundlesRead: sites.filter((s) => s.detail?.bundles).length,
    }),
    [sites, now]
  );

  // Live / unloaded / empty, from IVION's sites usage page.
  const usage = data?.usage || null;
  const liveMap = useMemo(() => new Map(sites.map((s) => [s.name, liveOf(s, usage)])), [sites, usage]);
  const live = useMemo(() => {
    const c = { live: 0, unloaded: 0, empty: 0, unknown: 0, livePanos: 0, unloadedGb: 0, liveGb: 0 };
    for (const v of liveMap.values()) {
      c[v.state]++;
      if (v.state === "live") {
        c.livePanos += v.panoramas;
        c.liveGb += gb(v.storage);
      }
      if (v.state === "unloaded") c.unloadedGb += gb(v.storage);
    }
    return c;
  }, [liveMap]);

  const clients = useMemo(() => [...new Set(sites.map((s) => s.link?.client).filter(Boolean) as string[])].sort(), [sites]);

  const runningTasks = useMemo(
    () => sites.flatMap((s) => (s.detail?.tasks || []).filter(running).map((t) => ({ s, t }))).sort((a, b) => Date.parse(b.t.startedAt || "0") - Date.parse(a.t.startedAt || "0")),
    [sites]
  );
  const dmTasks = useMemo(() => sites.filter((s) => dmRunning(s).length), [sites]);
  // Upload → processing → processed. Each tab holds only what is still at
  // that step: anything that moves on leaves it (and is counted as moved).
  const inRange = useCallback(
    (iso?: string | null) => {
      if (taskRange === "all") return true;
      const at = Date.parse(iso || "");
      return Number.isFinite(at) && now - at < Number(taskRange) * DAY;
    },
    [taskRange, now]
  );
  const flow = useMemo(() => {
    // Each step goes by its own date (not the scan date); before tracking, the scan date.
    const uploaded = recs.filter((x) => (x.st === "uploading" || x.st === "failed") && inRange(upAt(x.r) || x.r.recordedAt));
    const ready = recs.filter((x) => x.st === "ready" && inRange(readyAt(x.r) || x.r.recordedAt));
    const processed = recs.filter((x) => x.st === "processed" && inRange(x.r.processedAt));
    const day = (iso?: string | null) => !!iso && now - Date.parse(iso) < DAY;
    const later = (st: DStage) => !["uploading", "failed"].includes(st);
    const taskOf = (s: Site, r: Rec) => (s.detail?.tasks || []).find((t) => inList(t.datasetNames, r));
    return {
      uploaded,
      ready,
      processed,
      // Moved on in the last 24 hours.
      upDone: recs.filter((x) => later(x.st) && day(realSeen(x.r.uploadCompleteAt))).length,
      toTask: recs.filter((x) => !["uploading", "failed", "ready"].includes(x.st) && day(taskOf(x.s, x.r)?.startedAt)).length,
      toDm: recs.filter((x) => ["dm", "bundled", "added"].includes(x.st) && day(x.r.addedSeen)).length,
    };
  }, [recs, now, inRange]);

  // Finished processing tasks in the period, by the day they finished
  // (newest processed dataset, else start + duration, else start).
  const history = useMemo(() => {
    const inPeriod = (at: number) => taskRange === "all" || (Number.isFinite(at) && now - at < Number(taskRange) * DAY);
    const doneAt = (s: Site, t: Task) => {
      const ps = s.ledger.filter((r) => r.processedAt && inList(t.datasetNames, r)).map((r) => Date.parse(r.processedAt!));
      if (ps.length) return Math.max(...ps);
      const st = Date.parse(t.startedAt || "");
      return st;
    };
    const items = sites
      .flatMap((s) => (s.detail?.tasks || []).filter((t) => !running(t)).map((t) => ({ s, t, at: doneAt(s, t) })))
      .filter((x) => inPeriod(x.at))
      .sort((a, b) => (b.at || 0) - (a.at || 0));
    const days = new Map<string, typeof items>();
    for (const x of items) {
      const k = Number.isFinite(x.at) ? new Date(x.at).toDateString() : "Unknown date";
      days.set(k, [...(days.get(k) || []), x]);
    }
    return { count: items.length, days: [...days.entries()] };
  }, [sites, now, taskRange]);

  // Dataset management, step by step: scans not loaded → scans loaded (no
  // bundle) → in a bundle that is not loaded → bundle loaded (live).
  const dm = useMemo(() => {
    const inR = (iso?: string | null) => dmRange === "all" || (!!iso && now - Date.parse(iso) < Number(dmRange) * DAY);
    const scansLoaded = (s: Site, r: Rec): boolean | null => {
      const m = s.detail?.unbundledLoaded;
      if (!m) return null;
      for (const [n, v] of Object.entries(m)) if (scanTs(n) && scanTs(n) === (scanTs(r.name) || scanTs(r.key))) return v;
      return null;
    };
    const inDm = recs.filter((x) => x.st === "dm" && inR(x.r.addedSeen || x.r.processedAt)).map((x) => ({ ...x, loaded: scansLoaded(x.s, x.r) }));
    const notLoaded = inDm.filter((x) => x.loaded !== true);
    const loadedNoBundle = inDm.filter((x) => x.loaded === true);
    const done = (s: Site) => !!(s.handover?.cropped && s.handover?.cerqa && s.handover?.nas);
    // Sites with bundles but none loaded; finished ones (unloaded after the
    // handover) are counted apart, not listed as waiting.
    const unloadedSites = sites.filter((s) => (s.detail?.bundles || []).length && !loaded(s).length);
    const bundleNotLoaded = unloadedSites.filter((s) => !done(s));
    const finished = unloadedSites.filter(done).length;
    const live = sites.filter((s) => loaded(s).length).sort((a, b) => loadedPanos(b) - loadedPanos(a));
    return { notLoaded, loadedNoBundle, bundleNotLoaded, finished, live };
  }, [recs, sites, now, dmRange]);
  const newSites = useMemo(() => sites.filter((s) => isNew(s, now)), [sites, now]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const from = since === "all" ? 0 : now - Number(since) * DAY;
    return sites
      .filter((s) => {
        const st = stageOf.get(s.name);
        if (filter in D_LABEL && !s.ledger.some((r) => !r.gone && dStage(r, s) === filter)) return false;
        if ((filter === "aligned" || filter === "unload" || filter === "direct") && st !== filter) return false;
        if ((filter === "live" || filter === "unloaded" || filter === "empty") && liveMap.get(s.name)?.state !== filter) return false;
        if (filter === "unpublished" && s.lastPublished) return false;
        if (filter === "new" && !isNew(s, now) && !freshData(s, now)) return false;
        if (filter === "unlinked" && s.link) return false;
        if (client && s.link?.client !== client) return false;
        if (from && !s.ledger.some((r) => Date.parse(r.recordedAt || r.processedAt || "") >= from)) return false;
        if (!q) return true;
        return [s.name, s.description, s.link?.no, s.link?.name, s.link?.client, ...s.ledger.map((r) => r.name)].some((x) => x && x.toLowerCase().includes(q));
      })
      .sort((a, b) => Number(busy(b)) - Number(busy(a)) || latest(b) - latest(a));
  }, [sites, filter, client, since, search, now, stageOf, liveMap]);

  async function post(body: Record<string, unknown>) {
    await authFetch("/api/ivion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    load();
  }

  const inst = data?.instance;
  const lastFull = data?.scan?.kind === "full" ? data.scan.finishedAt : null;
  const pick = (f: Filter) => {
    setFilter((cur) => (cur === f ? "all" : f));
    setIvTab("projects");
    setTimeout(() => document.getElementById("iv-projects")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  return (
    <PageShell
      title="IVION"
      subtitle={
        data?.sitesReadAt
          ? `Read from IVION by SyncHub at 6 AM, 9 AM, 12 PM and 5 PM IST, and every 5 minutes for sites that are processing. ${lastFull ? `Last full read ${ago(lastFull, now)}.` : "First full read in progress."}`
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
            Update SyncHub on the SyncHub page and keep IVION signed in in Chrome. The first full read takes about half an hour.
          </EmptyState>
        </Panel>
      )}

      {sites.length > 0 && (
        <>
          <SubTabs
            label="IVION"
            active={ivTab}
            onPick={(t) => setIvTab(t as IvTab)}
            tabs={[
              { id: "processing", label: "Processing", count: runningTasks.length + flow.uploaded.length + flow.ready.length + flow.processed.length || null, dot: runningTasks.length ? "amber" : undefined },
              { id: "dm", label: "Dataset management", count: dm.notLoaded.length + dm.loadedNoBundle.length + dm.bundleNotLoaded.length || null },
              { id: "health", label: "Overall health", dot: sCount.unload ? "red" : undefined },
              { id: "projects", label: "Projects", count: k.total, dot: k.unlinked ? "red" : undefined },
            ]}
          />

          {ivTab === "processing" && (
            <>
          {/* Processing now: the live part of the page. */}
          <ProcessingNow runningTasks={runningTasks} dmTasks={dmTasks} now={now} />

          {/* Upload → processing → processed: the first stretch of the pipeline. */}
          <Panel className="relative mb-5 overflow-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-2 pt-3">
              <div>
                <h2 className="text-sm font-semibold">From upload to processed</h2>
                <p className="mt-0.5 text-xs text-[var(--faint)]">Only what is still at each step: anything that moves on to the next step leaves its tab</p>
              </div>
              <PeriodPick value={taskRange} onChange={setTaskRange} />
            </div>
            <FlowTabs
              tab={flowTab}
              setTab={setFlowTab}
              steps={[
                { id: "uploaded", label: "Uploaded", n: flow.uploaded.length, note: flow.uploaded.length ? "still uploading or validating" : "every upload is complete" },
                { id: "ready", label: "Ready for processing", n: flow.ready.length, note: flow.ready.length ? "complete, in no processing task" : "nothing waiting for a task" },
                { id: "processed", label: "Processed", n: flow.processed.length, note: flow.processed.length ? "not in dataset management yet" : "all moved to dataset management" },
              ]}
            />
            <div role="tabpanel" className="max-h-[32rem] divide-y divide-[var(--border)] overflow-y-auto">
              {flowTab === "uploaded" && (
                <>
                  <Moved n={flow.upDone} text="finished uploading and moved to Ready for processing" />
                  {flow.uploaded.length ? (
                    <Grouped
                      rows={flow.uploaded.map(({ s, r }) => ({ s, key: r.key, at: upAt(r) || r.recordedAt, isNew: fresh(r.firstSeen, now), panoramas: r.panoramas || 0 }))}
                      atLabel="uploaded"
                      id="up"
                      open={openGroup}
                      setOpen={setOpenGroup}
                      render={(g) => <RecLine r={g.s.ledger.find((x) => x.key === g.key)!} s={g.s} now={now} />}
                    />
                  ) : (
                    <p className="px-4 py-6 text-sm text-[var(--faint)]">Every upload is complete.</p>
                  )}
                </>
              )}
              {flowTab === "ready" && (
                <>
                  <Moved n={flow.toTask} text="went into a processing task" />
                  {flow.ready.length ? (
                    <Grouped
                      rows={flow.ready.map(({ s, r }) => ({ s, key: r.key, at: readyAt(r) || r.recordedAt, isNew: fresh(r.firstSeen, now), panoramas: r.panoramas || 0 }))}
                      atLabel="ready since"
                      id="ready"
                      open={openGroup}
                      setOpen={setOpenGroup}
                      render={(g) => <RecLine r={g.s.ledger.find((x) => x.key === g.key)!} s={g.s} now={now} />}
                    />
                  ) : (
                    <p className="px-4 py-6 text-sm text-[var(--faint)]">Every uploaded dataset is in a processing task.</p>
                  )}
                </>
              )}
              {flowTab === "processed" && (
                <>
                  <Moved n={flow.toDm} text="moved to dataset management" />
                  <SubHead title={`Waiting for dataset management · ${flow.processed.length}`} note="Processed, not added yet" />
                  {flow.processed.length ? (
                    <Grouped
                      rows={flow.processed.map(({ s, r }) => ({ s, key: r.key, at: r.processedAt, isNew: fresh(r.processedSeen, now), panoramas: r.panoramas || 0 }))}
                      atLabel="processed"
                      id="done"
                      open={openGroup}
                      setOpen={setOpenGroup}
                      render={(g) => <RecLine r={g.s.ledger.find((x) => x.key === g.key)!} s={g.s} now={now} />}
                    />
                  ) : (
                    <p className="px-4 py-6 text-sm text-[var(--faint)]">Every processed dataset is in dataset management.</p>
                  )}
                  <SubHead title={`Processed by date · ${history.count} task${history.count === 1 ? "" : "s"}`} note={taskRange === "all" ? "All time" : `Last ${taskRange} days`} />
                  {history.count ? (
                    history.days.map(([d, list]) => (
                      <div key={d}>
                        <div className="flex items-baseline justify-between gap-3 px-4 pb-1 pt-3">
                          <span className="text-xs font-semibold text-[var(--text)]">
                            {d === "Unknown date" ? d : new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
                          </span>
                          <span className="text-xs text-[var(--faint)]">
                            {list.length} task{list.length === 1 ? "" : "s"} · {list.reduce((a, x) => a + (x.t.datasets ?? x.t.datasetNames?.length ?? 0), 0)} datasets
                          </span>
                        </div>
                        {list.map(({ s, t }) => (
                          <TaskRow key={s.name + t.name} s={s} t={t} now={now} open={openGroup === `task:${s.name}:${t.name}`} onToggle={() => setOpenGroup(openGroup === `task:${s.name}:${t.name}` ? null : `task:${s.name}:${t.name}`)} />
                        ))}
                      </div>
                    ))
                  ) : (
                    <p className="px-4 py-6 text-sm text-[var(--faint)]">No processing task finished in this period.</p>
                  )}
                </>
              )}
            </div>
          </Panel>

            </>
          )}

          {ivTab === "dm" && (
            <>
          {/* Dataset management: from added to live. */}
          <Panel className="relative mb-5 overflow-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-2 pt-3">
              <div>
                <h2 className="text-sm font-semibold">Dataset management</h2>
                <p className="mt-0.5 text-xs text-[var(--faint)]">From added to live: scans loaded, bundled, bundle loaded. Anything that moves on leaves its tab</p>
              </div>
              <PeriodPick value={dmRange} onChange={setDmRange} />
            </div>
            <StepTabs
              tab={dmTab}
              setTab={(t) => setDmTab(t as DmTab)}
              cols={4}
              steps={[
                { id: "notLoaded", label: "Added, scans not loaded", n: dm.notLoaded.length, note: dm.notLoaded.length ? "datasets in dataset management" : "every added scan is loaded", tone: TONE.amber },
                { id: "loadedNoBundle", label: "Scans loaded, no bundle", n: dm.loadedNoBundle.length, note: dm.loadedNoBundle.length ? "ready for a bundle and alignment" : "every loaded scan is in a bundle", tone: TONE.violet },
                { id: "bundleNotLoaded", label: "Bundle not loaded", n: dm.bundleNotLoaded.length, note: dm.finished ? `sites · ${dm.finished} more finished and unloaded` : "sites with a bundle, none loaded", tone: TONE.red },
                { id: "live", label: "Bundle loaded", n: dm.live.length, note: `sites · ${num(live.livePanos)} panoramas live`, tone: TONE.green },
              ]}
            />
            <div role="tabpanel" className="max-h-[32rem] divide-y divide-[var(--border)] overflow-y-auto">
              {(dmTab === "notLoaded" || dmTab === "loadedNoBundle") &&
                ((dmTab === "notLoaded" ? dm.notLoaded : dm.loadedNoBundle).length ? (
                  <Grouped
                    rows={(dmTab === "notLoaded" ? dm.notLoaded : dm.loadedNoBundle).map(({ s, r }) => ({ s, key: r.key, at: r.addedSeen || r.processedAt, isNew: fresh(r.addedSeen, now), panoramas: r.panoramas || 0 }))}
                    id={dmTab}
                    open={openGroup}
                    setOpen={setOpenGroup}
                    extra={dmTab === "notLoaded" ? (rows) => (rows.some((g) => g.s.detail?.unbundledLoaded == null) ? "scan loading read on the next round" : "") : undefined}
                    render={(g) => {
                      const r = g.s.ledger.find((x) => x.key === g.key)!;
                      const l = dmTab === "loadedNoBundle";
                      return (
                        <DatasetLine name={r.name} isNew={fresh(r.addedSeen, now)} pill={<Pill tone={l ? "blue" : "amber"}>{l ? "Scans loaded" : "Scans not loaded"}</Pill>}>
                          processed {when(r.processedAt)}
                          {r.addedSeen ? ` · added ${when(r.addedSeen)}` : ""}
                          {r.panoramas ? ` · ${r.panoramas} panoramas` : ""}
                          {r.size ? ` · ${r.size}` : ""}
                        </DatasetLine>
                      );
                    }}
                  />
                ) : (
                  <p className="px-4 py-6 text-sm text-[var(--faint)]">{dmTab === "notLoaded" ? "Every dataset in dataset management has its scans loaded." : "Every loaded scan is in a bundle."}</p>
                ))}
              {dmTab === "bundleNotLoaded" &&
                (dm.bundleNotLoaded.length ? (
                  dm.bundleNotLoaded.map((s) => {
                    const b = s.detail?.bundles || [];
                    const v = liveMap.get(s.name);
                    return (
                      <Row
                        key={s.name}
                        s={s}
                        line={b.map((x) => `${x.name}${x.datasets ? ` (${x.datasets} datasets)` : ""}`).join(" · ")}
                        right={<Pill tone="red">{b.length} bundle{b.length === 1 ? "" : "s"} not loaded</Pill>}
                        sub={v?.state === "unloaded" ? `Not live · ${v.storage} of data kept` : v?.state === "empty" ? "Not live · no data stored" : "Not live"}
                      />
                    );
                  })
                ) : (
                  <p className="px-4 py-6 text-sm text-[var(--faint)]">No site is waiting with an unloaded bundle.</p>
                ))}
              {dmTab === "live" &&
                (dm.live.length ? (
                  dm.live.map((s) => {
                    const h = s.handover || {};
                    const doneN = [h.cropped, h.cerqa, h.nas].filter(Boolean).length;
                    const v = liveMap.get(s.name);
                    const st = stageOf.get(s.name);
                    return (
                      <Row
                        key={s.name}
                        s={s}
                        line={`${loaded(s).length} bundle${loaded(s).length === 1 ? "" : "s"} loaded · ${num(loadedPanos(s))} panoramas${v?.state === "live" ? ` · live on the Subscription page (${num(v.panoramas)} panos, ${v.storage})` : ""}${s.lastPublished ? ` · published ${day(s.lastPublished)}` : " · not published"}`}
                        right={
                          st === "unload" ? (
                            <Pill tone="red">Ready to unload</Pill>
                          ) : st === "aligned" ? (
                            <Pill tone="green">{doneN} of 3 handover steps</Pill>
                          ) : (
                            <Pill tone="amber">Still working</Pill>
                          )
                        }
                        sub={["Cropped & downloaded", "CERQA tour live", "Backed up on NAS"].filter((_, i) => ![h.cropped, h.cerqa, h.nas][i]).map((x) => `waiting: ${x}`).join(" · ") || "all handover steps done: unload it in IVION to free panoramas"}
                      />
                    );
                  })
                ) : (
                  <p className="px-4 py-6 text-sm text-[var(--faint)]">No bundle is loaded.</p>
                ))}
            </div>
          </Panel>

            </>
          )}

          {ivTab === "health" && (
            <>
          {/* Instance: what is live, from IVION's Subscription page. */}
          <Panel className="relative mb-5 overflow-hidden p-4">
            <span aria-hidden className="absolute inset-x-0 top-0 h-[3px]" style={{ backgroundColor: TONE.teal }} />
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold">Instance</h2>
              <span className="text-xs text-[var(--muted)]">
                {usage?.plan || "NavVis IVION"}
                {usage?.users ? ` · ${usage.users.used} of ${usage.users.total} users` : ""}
                {usage?.readAt ? ` · sites usage read ${ago(usage.readAt, now)}` : " · sites usage not read yet (SyncHub 0.10)"}
              </span>
            </div>
            <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Step label="Live sites (bundle loaded)" n={live.live} unit="sites" tone="green" active={filter === "live"} onClick={() => pick("live")} note={`${num(live.livePanos)} panoramas · ${fmtGb(live.liveGb)}`} />
              <Step label="Unloaded sites (data kept)" n={live.unloaded} unit="sites" tone="amber" active={filter === "unloaded"} onClick={() => pick("unloaded")} note={`${fmtGb(live.unloadedGb)} still stored`} />
              <Step label="Empty sites" n={live.empty} unit="sites" tone="neutral" active={filter === "empty"} onClick={() => pick("empty")} note="no panoramas, no storage" />
            </ol>
            <div className="mt-4 grid gap-4 border-t border-[var(--border)] pt-4 md:grid-cols-2 xl:grid-cols-4">
              {(usage?.panoramas || inst?.panoramas) && (
                <Meter label="Panoramas counted" text={`${num((usage?.panoramas || inst!.panoramas!).used)} of ${num((usage?.panoramas || inst!.panoramas!).total)}`} pct={((usage?.panoramas || inst!.panoramas!).used / (usage?.panoramas || inst!.panoramas!).total) * 100} />
              )}
              {inst?.storage && <Meter label="Cloud storage" text={`${inst.storage.used} of ${inst.storage.total}`} pct={pctOf(inst.storage.used, inst.storage.total)} />}
              {usage?.instanceStorage && (
                <div>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-[var(--muted)]">Instance storage</span>
                    <span className="num text-xs">{usage.instanceStorage}</span>
                  </div>
                  <p className="mt-1.5 text-xs text-[var(--faint)]">Data of the loaded sites</p>
                </div>
              )}
              {inst?.balance && <Meter label="Processing balance used" text={`${num(inst.balance.used)} of ${num(inst.balance.total)} units`} pct={(inst.balance.used / inst.balance.total) * 100} warnAt={95} />}
            </div>
          </Panel>

          {/* The pipeline: each step is a filter. */}
          <Panel className="mb-5 p-4">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold">Pipeline</h2>
              <span className="text-xs text-[var(--muted)]">
                {k.total} sites · {k.published} published · {k.loadedBundles} bundles loaded
                {k.newSites ? ` · ${k.newSites} new today` : ""}
              </span>
            </div>
            <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
              <Step label="Uploading / validating" n={dCount.uploading + dCount.failed} unit="datasets" tone="amber" active={filter === "uploading"} onClick={() => pick("uploading")} note={dCount.failed ? `${dCount.failed} failed` : undefined} />
              <Step label="Ready for processing" n={dCount.ready} unit="datasets: in no task" tone="red" active={filter === "ready"} onClick={() => pick("ready")} />
              <Step label="Processing" n={dCount.processing} unit="datasets" tone="amber" active={filter === "processing"} onClick={() => pick("processing")} note={runningTasks.length ? `${runningTasks.length} tasks running` : undefined} />
              <Step label="Ready to download & align" n={dCount.processed} unit="processed, not added" tone="blue" active={filter === "processed"} onClick={() => pick("processed")} />
              <Step label="Ready for alignment" n={dCount.dm} unit="in dataset mgmt, no bundle" tone="blue" active={filter === "dm"} onClick={() => pick("dm")} />
              <Step label="In a bundle" n={dCount.bundled + dCount.added} unit="datasets" tone="green" active={filter === "bundled"} onClick={() => pick("bundled")} note={dCount.added ? `${dCount.added} not checked yet` : undefined} />
              <Step label="Aligned, ready for CERQA" n={sCount.aligned} unit="sites" tone="blue" active={filter === "aligned"} onClick={() => pick("aligned")} />
              <Step label="Ready to unload" n={sCount.unload} unit="sites" tone="red" active={filter === "unload"} onClick={() => pick("unload")} note={sCount.direct ? `${sCount.direct} loaded directly` : undefined} />
            </ol>
          </Panel>

          <SiteHealth sites={sites} liveMap={liveMap} stageOf={stageOf} onOpen={(name) => { setIvTab("projects"); setSearch(name); setOpen(name); }} />
            </>
          )}

          {ivTab === "projects" && (
            <>
          <div className="mb-5 grid gap-4 xl:grid-cols-2">
            <Section tone="pink" title="Not linked to a Tijori project" sub="Link each one so both pages show the same project" count={k.unlinked} empty="Every IVION site is linked to a Tijori project.">
              {sites
                .filter((s) => !s.link)
                .map((s) => (
                  <div key={s.name} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm">{s.name}</p>
                      <p className="truncate text-xs text-[var(--faint)]">
                        {s.description || "No description"} · <LiveText v={liveMap.get(s.name)} />
                      </p>
                    </div>
                    <button type="button" onClick={() => setLinking(s)} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E879A6]/40 px-2 py-1 text-xs text-[#E879A6] hover:bg-[#E879A6]/10">
                      <Link2 size={12} /> Link
                    </button>
                  </div>
                ))}
            </Section>

            <Section tone="slate" title="New sites (last 24 h)" count={newSites.length} empty="No new sites since the last day.">
              {newSites.map((s) => (
                <Row key={s.name} s={s} line={s.description || "No description"} right={<span className="text-xs text-[var(--muted)]">{ago(s.firstSeen, now)}</span>} />
              ))}
            </Section>
          </div>

          <div id="iv-projects" className="mb-3 flex scroll-mt-4 flex-col gap-3">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <h2 className="text-base font-semibold">Projects</h2>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Select value={client} onChange={setClient} label="Client">
                  <option value="">All clients</option>
                  {clients.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </Select>
                <Select value={since} onChange={setSince} label="Data recorded">
                  <option value="all">Any time</option>
                  <option value="1">Data in the last day</option>
                  <option value="7">Data in the last 7 days</option>
                  <option value="30">Data in the last 30 days</option>
                  <option value="90">Data in the last 90 days</option>
                </Select>
                <SearchBox value={search} onChange={setSearch} placeholder="Search project, site or dataset" />
              </div>
            </div>
            <ChipRow>
              <Chip active={filter === "all"} onClick={() => setFilter("all")} count={k.total}>All</Chip>
              {(Object.keys(D_LABEL) as DStage[]).map((st) => (
                <Chip key={st} active={filter === st} onClick={() => setFilter(st)} count={sites.filter((s) => s.ledger.some((r) => !r.gone && dStage(r, s) === st)).length}>
                  {D_LABEL[st]}
                </Chip>
              ))}
              <Chip active={filter === "aligned"} onClick={() => setFilter("aligned")} count={sCount.aligned}>Aligned</Chip>
              <Chip active={filter === "unload"} onClick={() => setFilter("unload")} count={sCount.unload} tone="red">Ready to unload</Chip>
              <Chip active={filter === "unloaded"} onClick={() => setFilter("unloaded")} count={sCount.unloaded}>Unloaded</Chip>
              <Chip active={filter === "direct"} onClick={() => setFilter("direct")} count={sCount.direct}>Loaded directly</Chip>
              <Chip active={filter === "unpublished"} onClick={() => setFilter("unpublished")} count={k.total - k.published}>Never published</Chip>
              <Chip active={filter === "new"} onClick={() => setFilter("new")}>New</Chip>
              <Chip active={filter === "unlinked"} onClick={() => setFilter("unlinked")} count={k.unlinked} tone="red">Not linked</Chip>
            </ChipRow>
          </div>

          <Panel className="overflow-hidden">
            <div className="hidden grid-cols-[minmax(0,2.4fr)_minmax(0,1.6fr)_8rem_minmax(0,1.3fr)_9rem] gap-4 border-b border-[var(--border)] px-4 py-2.5 text-xs text-[var(--faint)] lg:grid">
              <span>Project</span>
              <span>Data received</span>
              <span>In IVION now</span>
              <span>Where it is</span>
              <span>Bundles</span>
            </div>
            {!shown.length && <EmptyState title="No projects match these filters." />}
            {shown.map((s) => {
              const live = s.ledger.filter((r) => !r.gone);
              const size = s.ledger.reduce((a, r) => a + gb(r.size), 0);
              const pano = s.ledger.reduce((a, r) => a + (r.panoramas || 0), 0);
              const last = latest(s);
              const st = stageOf.get(s.name)!;
              const counts = new Map<DStage, number>();
              for (const r of live) counts.set(dStage(r, s), (counts.get(dStage(r, s)) || 0) + 1);
              const open_ = [...counts.entries()].filter(([x]) => x !== "added");
              const isOpen = open === s.name;
              return (
                <div key={s.name} className="border-b border-[var(--border)] last:border-0">
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : s.name)}
                    aria-expanded={isOpen}
                    className="grid w-full grid-cols-1 gap-1 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-2)] lg:grid-cols-[minmax(0,2.4fr)_minmax(0,1.6fr)_8rem_minmax(0,1.3fr)_9rem] lg:items-center lg:gap-4"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {isOpen ? <ChevronDown size={15} className="shrink-0 text-[var(--faint)]" /> : <ChevronRight size={15} className="shrink-0 text-[var(--faint)]" />}
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">
                          <LinkText link={s.link} />
                        </span>
                        <span className="block truncate text-xs text-[var(--muted)]">
                          IVION: {s.name}
                          {s.description ? ` · ${s.description}` : ""}
                        </span>
                      </span>
                      {busy(s) && <Pill tone="amber">Processing</Pill>}
                      {isNew(s, now) ? <Pill tone="blue">New site</Pill> : freshData(s, now) ? <Pill tone="blue">New data</Pill> : null}
                    </span>
                    <span className="pl-6 text-xs text-[var(--muted)] lg:pl-0">
                      {s.ledger.length ? (
                        <>
                          {s.ledger.length} datasets · {num(pano)} panos · {fmtGb(size)}
                          <span className="block text-[var(--faint)]">latest {last ? day(new Date(last).toISOString()) : "—"}</span>
                        </>
                      ) : (
                        <span className="text-[var(--faint)]">{s.detail ? "no datasets" : "not read yet"}</span>
                      )}
                    </span>
                    <span className="pl-6 text-xs lg:pl-0">
                      <LiveBadge v={liveMap.get(s.name)} />
                    </span>
                    <span className="flex flex-wrap gap-1 pl-6 lg:pl-0">
                      {open_.length ? (
                        open_.map(([x, n]) => (
                          <Pill key={x} tone={D_TONE[x]}>
                            {n} {D_LABEL[x].toLowerCase()}
                          </Pill>
                        ))
                      ) : (
                        <Pill tone={st === "unload" ? "red" : st === "aligned" ? "blue" : st === "unloaded" ? "neutral" : st === "direct" ? "blue" : "neutral"}>{S_LABEL[st]}</Pill>
                      )}
                    </span>
                    <span className="pl-6 lg:pl-0">
                      {!s.detail?.bundles ? (
                        <span className="text-xs text-[var(--faint)]">not read yet</span>
                      ) : loaded(s).length ? (
                        <Pill tone="green">
                          {loaded(s).length} loaded{unloaded(s).length ? `, ${unloaded(s).length} unloaded` : ""}
                        </Pill>
                      ) : s.detail.bundles.length ? (
                        <Pill tone="neutral">{s.detail.bundles.length} unloaded</Pill>
                      ) : (
                        <span className="text-xs text-[var(--faint)]">none</span>
                      )}
                    </span>
                  </button>
                  {isOpen && (
                    <SiteDetail
                      s={s}
                      now={now}
                      stage={st}
                      onLink={() => setLinking(s)}
                      onTick={(field, on) => post({ action: "handover", site: s.name, field, on })}
                    />
                  )}
                </div>
              );
            })}
          </Panel>
            </>
          )}
          {inst?.readAt && <p className="mt-3 text-xs text-[var(--faint)]">Last read from IVION {ago(inst.readAt, now)}.</p>}
        </>
      )}

      <LinkModal
        key={linking?.name || "none"}
        site={linking}
        projects={data?.projects || []}
        onClose={() => setLinking(null)}
        onSave={(site, no) => {
          setLinking(null);
          post({ action: "link", site, no });
        }}
      />
    </PageShell>
  );
}

function LiveBadge({ v }: { v?: { state: Live; panoramas: number; storage: string } }) {
  if (!v || v.state === "unknown") return <span className="text-[var(--faint)]">—</span>;
  if (v.state === "live")
    return (
      <span className="flex flex-col gap-0.5">
        <Pill tone="green">Live</Pill>
        <span className="num text-[var(--muted)]">{num(v.panoramas)} panos · {v.storage}</span>
      </span>
    );
  if (v.state === "unloaded")
    return (
      <span className="flex flex-col gap-0.5">
        <Pill tone="amber">Unloaded</Pill>
        <span className="num text-[var(--muted)]">{v.storage} stored</span>
      </span>
    );
  return <Pill tone="neutral">Empty</Pill>;
}

function latest(s: Site) {
  const t = [...s.ledger.map((r) => r.recordedAt || r.processedAt), ...(s.detail?.tasks || []).map((x) => x.startedAt)].filter(Boolean).map((x) => Date.parse(x as string)).filter(Number.isFinite);
  return t.length ? Math.max(...t) : 0;
}

function Step({ label, n, unit, tone, active, onClick, note }: { label: string; n: number; unit: string; tone: "amber" | "red" | "blue" | "green" | "neutral"; active: boolean; onClick: () => void; note?: string }) {
  const color = { amber: "var(--amber)", red: "var(--red)", blue: "var(--accent)", green: "var(--green)", neutral: "var(--faint)" }[tone];
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className={`h-full w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${active ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--border)] hover:border-[var(--border-strong)]"}`}
      >
        <span className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
          {label}
        </span>
        <span className="num mt-1 block text-2xl font-semibold leading-none" style={{ color: n ? undefined : "var(--faint)" }}>
          {n}
        </span>
        <span className="mt-0.5 block text-xs text-[var(--faint)]">{note || unit}</span>
      </button>
    </li>
  );
}

function RecLine({ r, s, now }: { r: Rec; s: Site; now: number }) {
  if (!r) return null;
  const st = dStage(r, s);
  return (
    <DatasetLine name={r.name} isNew={fresh(r.firstSeen, now)} pill={<Pill tone={D_TONE[st]}>{st === "uploading" && r.uploadStatus ? r.uploadStatus.toLowerCase() : D_LABEL[st]}</Pill>}>
      <span title={r.recordedAt ? `IVION "Recorded at": ${when(r.recordedAt)} India time` : undefined}>
        scanned {scanTime(r.name) ? `${scanTime(r.name)} site time` : capWhen(r.recordedAt)}
      </span>
      {r.firstSeen === "initial" ? " · in IVION before tracking began" : upAt(r) ? ` · uploaded ${when(upAt(r))}` : ""}
      {realSeen(r.uploadCompleteAt) && realSeen(r.uploadCompleteAt) !== upAt(r) ? ` · upload complete ${when(r.uploadCompleteAt)}` : ""}
      {r.processedAt ? ` · processed ${when(r.processedAt)}` : ""}
      {r.panoramas ? ` · ${r.panoramas} panoramas` : ""}
      {r.size ? ` · ${r.size}` : ""}
    </DatasetLine>
  );
}

// Capture time written in a dataset name (the scanner's local time).
function capWhen(s?: string | null) {
  return when(s);
}

// The scan's date and time as the scanner wrote it in the dataset name (the
// site's local time, e.g. "2026-12-14_18.28.54" → "Dec 14, 2026, 6:28 PM").
// IVION's "Recorded at" is the same moment in India time, which for US scans
// can fall on the next day, so the name's date is the one to go by.
function scanTime(name: string): string | null {
  const m = name.match(/(\d{4})-(\d{2})-(\d{2})_(\d{2})\.(\d{2})\.(\d{2})/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  const thisYear = +m[1] === new Date().getFullYear();
  return d.toLocaleString("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit" });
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

// Each kind of section has its own colour (a thin bar on top, a dot by the
// title), so the page reads at a glance:
//  amber processing · red ready for processing · blue tasks and processed ·
//  violet download/align · green bundles · pink not linked · teal instance · slate new
const TONE = {
  amber: "var(--amber)",
  red: "var(--red)",
  blue: "var(--accent)",
  violet: "#8B7CF6",
  green: "var(--green)",
  pink: "#E879A6",
  teal: "#2DB5A8",
  slate: "#7C8BA1",
} as const;
type Tone = keyof typeof TONE;

function Section({ title, count, empty, children, tone = "slate", sub, wide, action }: { title: string; count: number; empty: string; children: React.ReactNode; tone?: Tone; sub?: string; wide?: boolean; action?: React.ReactNode }) {
  const c = TONE[tone];
  return (
    <Panel className={`relative flex flex-col overflow-hidden ${wide ? "" : "max-h-[26rem]"}`}>
      <span aria-hidden className="absolute inset-x-0 top-0 h-[3px]" style={{ backgroundColor: c }} />
      <div className="flex items-baseline justify-between gap-3 border-b border-[var(--border)] px-4 py-3" style={{ background: `linear-gradient(180deg, color-mix(in srgb, ${c} 9%, transparent), transparent)` }}>
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: c }} />
            {title}
          </h2>
          {sub && <p className="mt-0.5 pl-4 text-xs text-[var(--faint)]">{sub}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {action}
          <span className="num rounded-full px-2 py-0.5 text-xs" style={{ color: c, backgroundColor: `color-mix(in srgb, ${c} 14%, transparent)` }}>
            {count}
          </span>
        </div>
      </div>
      <div className="flex-1 divide-y divide-[var(--border)] overflow-y-auto">
        {count ? children : <p className="px-4 py-6 text-sm text-[var(--faint)]">{empty}</p>}
      </div>
    </Panel>
  );
}

type IvTab = "processing" | "dm" | "health" | "projects";
type FlowTab = "uploaded" | "ready" | "processed";
type DmTab = "notLoaded" | "loadedNoBundle" | "bundleNotLoaded" | "live";

// Every site with what it holds in IVION now (from the Subscription page):
// live sites by panoramas, then unloaded ones by the storage they keep.
function SiteHealth({ sites, liveMap, stageOf, onOpen }: { sites: Site[]; liveMap: Map<string, { state: Live; panoramas: number; storage: string }>; stageOf: Map<string, SStage>; onOpen: (name: string) => void }) {
  const [show, setShow] = useState<"all" | Live>("all");
  const rows = sites
    .map((s) => ({ s, v: liveMap.get(s.name) || { state: "unknown" as Live, panoramas: 0, storage: "" } }))
    .filter((x) => show === "all" || x.v.state === show)
    .sort((a, b) => {
      const o = { live: 0, unloaded: 1, empty: 2, unknown: 3 } as const;
      return o[a.v.state] - o[b.v.state] || b.v.panoramas - a.v.panoramas || gb(b.v.storage) - gb(a.v.storage);
    });
  const totalPanos = rows.reduce((a, x) => a + x.v.panoramas, 0) || 1;
  const n = (st: Live) => sites.filter((s) => liveMap.get(s.name)?.state === st).length;
  return (
    <Panel className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-2 pt-3">
        <div>
          <h2 className="text-sm font-semibold">Sites in IVION now</h2>
          <p className="mt-0.5 text-xs text-[var(--faint)]">Panoramas and storage per site, from IVION&apos;s Subscription page</p>
        </div>
        <div role="group" aria-label="Show" className="flex rounded-lg border border-[var(--border)] p-0.5">
          {(
            [
              ["all", `All ${sites.length}`],
              ["live", `Live ${n("live")}`],
              ["unloaded", `Unloaded ${n("unloaded")}`],
              ["empty", `Empty ${n("empty")}`],
            ] as const
          ).map(([v, l]) => (
            <button key={v} type="button" aria-pressed={show === v} onClick={() => setShow(v)} className={`rounded-md px-2.5 py-1 text-xs ${show === v ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_7rem_6rem_11rem] gap-3 border-y border-[var(--border)] bg-[var(--surface-2)]/50 px-4 py-2 text-xs text-[var(--faint)]">
        <span>Site</span>
        <span>State</span>
        <span className="text-right">Storage</span>
        <span>Panoramas loaded</span>
      </div>
      <ul className="max-h-[34rem] divide-y divide-[var(--border)] overflow-y-auto">
        {rows.map(({ s, v }) => (
          <li key={s.name}>
            <button type="button" onClick={() => onOpen(s.name)} className="grid w-full grid-cols-[minmax(0,1fr)_7rem_6rem_11rem] items-center gap-3 px-4 py-2.5 text-left hover:bg-[var(--surface-2)]">
              <span className="min-w-0">
                <span className="block truncate text-sm">
                  {s.link ? <span className="num mr-1.5 text-[var(--accent)]">P{s.link.no}</span> : null}
                  {s.link?.name || s.name}
                </span>
                <span className="block truncate text-xs text-[var(--faint)]">
                  IVION: {s.name}
                  {stageOf.get(s.name) === "unload" ? " · ready to unload" : ""}
                </span>
              </span>
              <span>
                {v.state === "live" ? <Pill tone="green">Live</Pill> : v.state === "unloaded" ? <Pill tone="amber">Unloaded</Pill> : v.state === "empty" ? <Pill tone="neutral">Empty</Pill> : <span className="text-xs text-[var(--faint)]">not read</span>}
              </span>
              <span className="num text-right text-xs text-[var(--muted)]">{v.storage || "—"}</span>
              <span className="flex items-center gap-2">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-2)]">
                  <span className="block h-full rounded-full bg-[var(--green)]" style={{ width: `${v.panoramas ? Math.max(3, (v.panoramas / totalPanos) * 100) : 0}%` }} />
                </span>
                <span className="num w-12 text-right text-xs">{v.panoramas ? num(v.panoramas) : "0"}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function PeriodPick({ value, onChange }: { value: "7" | "14" | "30" | "all"; onChange: (v: "7" | "14" | "30" | "all") => void }) {
  return (
    <div role="group" aria-label="Period" className="flex rounded-lg border border-[var(--border)] p-0.5">
      {(["7", "14", "30", "all"] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={`rounded-md px-2.5 py-1 text-xs transition-colors ${value === v ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}
        >
          {v === "all" ? "All time" : `${v} days`}
        </button>
      ))}
    </div>
  );
}

// Steps as tabs, read left to right like a timeline.
function StepTabs({ tab, setTab, steps, cols = 3 }: { tab: string; setTab: (t: string) => void; steps: { id: string; label: string; n: number; note: string; tone: string }[]; cols?: 3 | 4 }) {
  return (
    <div role="tablist" className={`grid grid-cols-1 border-y border-[var(--border)] ${cols === 4 ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-3"}`}>
      {steps.map((st, i) => {
        const on = tab === st.id;
        const c = st.tone;
        return (
          <button
            key={st.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => setTab(st.id)}
            className={`relative flex items-center gap-3 px-4 py-3 text-left transition-colors ${i ? "sm:border-l sm:border-[var(--border)]" : ""} ${on ? "" : "hover:bg-[var(--surface-2)]"}`}
            style={on ? { background: `color-mix(in srgb, ${c} 10%, transparent)` } : undefined}
          >
            <span className="num flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold" style={on ? { backgroundColor: c, color: "#0B1017" } : { color: c, boxShadow: `inset 0 0 0 1.5px ${c}` }}>
              {i + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-sm ${on ? "font-semibold text-[var(--text)]" : "text-[var(--muted)]"}`}>{st.label}</span>
              <span className="block truncate text-xs text-[var(--faint)]">{st.note}</span>
            </span>
            <span className="num text-2xl font-semibold leading-none" style={{ color: st.n ? c : "var(--faint)" }}>
              {st.n}
            </span>
            {i < steps.length - 1 && <ChevronRight size={16} aria-hidden className="absolute -right-2 top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-[var(--surface)] text-[var(--faint)] sm:block" />}
            {on && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[2px]" style={{ backgroundColor: c }} />}
          </button>
        );
      })}
    </div>
  );
}
const FLOW_TONE: Record<FlowTab, string> = { uploaded: TONE.slate, ready: TONE.red, processed: TONE.violet };

// The three steps as tabs, read left to right like a timeline.
function FlowTabs({ tab, setTab, steps }: { tab: FlowTab; setTab: (t: FlowTab) => void; steps: { id: FlowTab; label: string; n: number; note: string }[] }) {
  return (
    <div role="tablist" aria-label="Upload to processed" className="grid grid-cols-1 border-y border-[var(--border)] sm:grid-cols-3">
      {steps.map((st, i) => {
        const on = tab === st.id;
        const c = FLOW_TONE[st.id];
        return (
          <button
            key={st.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => setTab(st.id)}
            className={`relative flex items-center gap-3 px-4 py-3 text-left transition-colors ${i ? "sm:border-l sm:border-[var(--border)]" : ""} ${on ? "" : "hover:bg-[var(--surface-2)]"}`}
            style={on ? { background: `color-mix(in srgb, ${c} 10%, transparent)` } : undefined}
          >
            <span
              className="num flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
              style={on ? { backgroundColor: c, color: "#0B1017" } : { color: c, boxShadow: `inset 0 0 0 1.5px ${c}` }}
            >
              {i + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-sm ${on ? "font-semibold text-[var(--text)]" : "text-[var(--muted)]"}`}>{st.label}</span>
              <span className="block truncate text-xs text-[var(--faint)]">{st.note}</span>
            </span>
            <span className="num text-2xl font-semibold leading-none" style={{ color: st.n ? c : "var(--faint)" }}>
              {st.n}
            </span>
            {i < steps.length - 1 && (
              <ChevronRight size={16} aria-hidden className="absolute -right-2 top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-[var(--surface)] text-[var(--faint)] sm:block" />
            )}
            {on && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[2px]" style={{ backgroundColor: c }} />}
          </button>
        );
      })}
    </div>
  );
}

// What left this step in the last 24 hours.
function Moved({ n, text }: { n: number; text: string }) {
  if (!n) return null;
  return (
    <div className="flex items-center gap-2 bg-[var(--green)]/10 px-4 py-2 text-xs text-[var(--green)]">
      <Check size={14} className="shrink-0" />
      <span>
        <span className="num font-semibold">{n}</span> dataset{n === 1 ? "" : "s"} {text} in the last 24 h
      </span>
    </div>
  );
}

function SubHead({ title, note }: { title: string; note?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 bg-[var(--surface-2)]/50 px-4 py-2">
      <span className="text-xs font-medium text-[var(--muted)]">{title}</span>
      {note && <span className="text-xs text-[var(--faint)]">{note}</span>}
    </div>
  );
}

type GRow = { s: Site; key: string; at?: string | null; isNew: boolean; panoramas: number };

// Datasets grouped by project: one line per project, opened to list them.
function Grouped({ rows, id, open, setOpen, render, extra, atLabel }: { rows: GRow[]; id: string; open: string | null; setOpen: (v: string | null) => void; render: (r: GRow) => React.ReactNode; extra?: (rows: GRow[]) => string; atLabel?: string }) {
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
                <span className="num whitespace-nowrap text-xs text-[var(--muted)]">
                  {atLabel && g.latest ? <span className="font-sans text-[var(--faint)]">{atLabel} </span> : null}
                  {g.latest ? when(new Date(g.latest).toISOString()) : "—"}
                </span>
              </div>
              <p className="mt-0.5 pl-5 text-xs text-[var(--muted)]">
                {g.rows.length} dataset{g.rows.length === 1 ? "" : "s"}
                {pano ? ` · ${num(pano)} panoramas` : ""}
                {extra && extra(g.rows) ? <span className="text-[var(--faint)]"> · {extra(g.rows)}</span> : null}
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
      {s.link ? (
        <a href={`/time-tracking?project=${encodeURIComponent(s.link.no)}`} onClick={(e) => e.stopPropagation()} title="Open this project on Time Tracking" className="num mr-1.5 text-[var(--accent)] hover:underline">
          P{s.link.no}
        </a>
      ) : (
        <span className="mr-1.5 rounded bg-[#E879A6]/15 px-1 text-[11px] text-[#E879A6]">not linked</span>
      )}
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
    ev.push({ at: Date.parse(b.at), label: `Processed ${b.items.length} dataset${b.items.length === 1 ? "" : "s"}`, sub: b.items.every((x) => isAdded(x.status)) ? "added to dataset management" : "not all added yet", isNew: b.items.some((x) => fresh(x.firstSeen, now)), tone: "blue" });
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

function SiteDetail({ s, now, stage, onLink, onTick }: { s: Site; now: number; stage: SStage; onLink: () => void; onTick: (field: keyof Handover, on: boolean) => void }) {
  const d = s.detail;
  const ev = d ? activity(s, now) : [];
  const h = s.handover || {};
  const live = s.ledger.filter((r) => !r.gone);
  const latestAdded = Math.max(0, ...live.filter((r) => isAdded(r.status)).map((r) => Date.parse(r.processedAt || "") || 0));
  const checks: [string, boolean][] = [
    ["A bundle is loaded", loaded(s).length > 0],
    ["Site published after the newest data", !!s.lastPublished && Date.parse(s.lastPublished) >= latestAdded],
    ["Nothing processing", !busy(s)],
    ["All data in a bundle", live.every((r) => ["added", "bundled", "earlier"].includes(dStage(r, s)))],
  ];
  const ticks: [keyof Handover, string][] = [
    ["cropped", "Cropped & downloaded"],
    ["cerqa", "CERQA Vision tour live"],
    ["nas", "Backed up on NAS"],
  ];
  const size = s.ledger.reduce((a, r) => a + gb(r.size), 0);
  const pano = s.ledger.reduce((a, r) => a + (r.panoramas || 0), 0);
  const days = [...new Set(s.ledger.map((r) => (r.recordedAt || "").slice(0, 10)).filter(Boolean))];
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
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="font-medium text-[var(--faint)]">Alignment and handover</h3>
                <Pill tone={stage === "unload" ? "red" : stage === "aligned" ? "blue" : "neutral"}>{S_LABEL[stage]}</Pill>
              </div>
              <ul className="space-y-1">
                {checks.map(([label, ok]) => (
                  <li key={label} className={`flex items-center gap-2 ${ok ? "text-[var(--text)]" : "text-[var(--faint)]"}`}>
                    <span className={`flex h-4 w-4 items-center justify-center rounded-full ${ok ? "bg-[var(--green)]/20 text-[var(--green)]" : "border border-[var(--border-strong)]"}`}>{ok && <Check size={11} />}</span>
                    {label}
                    <span className="text-[var(--faint)]">(from IVION)</span>
                  </li>
                ))}
                {ticks.map(([field, label]) => (
                  <li key={field}>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={!!h[field]} onChange={(e) => onTick(field, e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
                      <span className={h[field] ? "text-[var(--text)]" : "text-[var(--muted)]"}>{label}</span>
                      {h[field] && <span className="text-[var(--faint)]">ticked {day(h[field])}</span>}
                    </label>
                  </li>
                ))}
              </ul>
              {stage === "unload" && <p className="mt-2 text-[var(--red)]">Everything is done: unload this bundle in IVION to free {num(loadedPanos(s))} panoramas.</p>}
            </div>

            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs">
              <h3 className="mb-2 font-medium text-[var(--faint)]">Data received</h3>
              {s.ledger.length ? (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
                  <Fact k="Datasets" v={num(s.ledger.length)} />
                  <Fact k="Panoramas" v={num(pano)} />
                  <Fact k="Size" v={fmtGb(size)} />
                  <Fact k="Scan days" v={num(days.length)} />
                  <Fact k="First data" v={day(s.ledger.map((r) => r.recordedAt).filter(Boolean).sort()[0])} />
                  <Fact k="Latest data" v={day(s.ledger.map((r) => r.recordedAt).filter(Boolean).sort().pop())} />
                </dl>
              ) : (
                <p className="text-[var(--faint)]">{d.bundles?.length ? "No uploads or processing in IVION: the bundles were loaded directly into dataset management." : "No datasets yet."}</p>
              )}
            </div>
          </div>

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

          {s.ledger.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              <h3 className="border-b border-[var(--border)] px-3 py-2 text-xs font-medium text-[var(--faint)]">Project record: every dataset received</h3>
              <div className="max-h-96 overflow-auto">
                <table className="w-full min-w-[56rem] text-left text-xs">
                  <thead className="sticky top-0 bg-[var(--surface)] text-[var(--faint)]">
                    <tr>
                      <th className="px-3 py-2 font-normal">Dataset</th>
                      <th className="px-3 py-2 font-normal">Recorded</th>
                      <th className="px-3 py-2 font-normal">Uploaded</th>
                      <th className="px-3 py-2 font-normal">Processed</th>
                      <th className="px-3 py-2 font-normal">Added</th>
                      <th className="px-3 py-2 text-right font-normal">Panos</th>
                      <th className="px-3 py-2 text-right font-normal">Size</th>
                      <th className="px-3 py-2 font-normal">Where it is</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {s.ledger.map((r) => {
                      const st = dStage(r, s);
                      const seen = (x?: string | null) => (!x ? "—" : x === r.firstSeen && r.firstSeen === "initial" ? "before tracking" : when(x));
                      return (
                        <tr key={r.key} className={r.gone ? "opacity-60" : ""}>
                          <td className="max-w-[22rem] px-3 py-1.5">
                            <span className="block truncate" title={r.name}>{r.name}</span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-1.5 text-[var(--muted)]">{capWhen(r.recordedAt)}</td>
                          <td className="whitespace-nowrap px-3 py-1.5 text-[var(--muted)]">{r.firstSeen === "initial" ? "before tracking" : seen(r.uploadedSeen)}</td>
                          <td className="whitespace-nowrap px-3 py-1.5 text-[var(--muted)]">{when(r.processedAt)}</td>
                          <td className="whitespace-nowrap px-3 py-1.5 text-[var(--muted)]">{r.addedSeen ? (r.firstSeen === "initial" && r.addedSeen === r.lastSeen ? "yes" : day(r.addedSeen)) : "—"}</td>
                          <td className="num px-3 py-1.5 text-right">{r.panoramas ?? "—"}</td>
                          <td className="num whitespace-nowrap px-3 py-1.5 text-right">{r.size || "—"}</td>
                          <td className="whitespace-nowrap px-3 py-1.5">
                            <span className="flex gap-1">
                              {fresh(r.firstSeen, now) && <Pill tone="blue">New</Pill>}
                              {r.gone ? <Pill tone="neutral">Removed from IVION {day(r.gone)}</Pill> : <Pill tone={D_TONE[st]}>{st === "uploading" && r.uploadStatus ? r.uploadStatus.toLowerCase() : D_LABEL[st]}</Pill>}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="grid gap-4 xl:grid-cols-2">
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
            <Mini title="Dataset management" empty={d.bundles ? "No alignment bundles." : "Not read yet."}>
              {(d.bundles || []).map((b) => (
                <li key={b.name} className="py-1.5">
                  <div className="flex justify-between gap-2">
                    <span className="truncate" title={b.name}>{b.name}</span>
                    <Pill tone={b.loaded ? "green" : b.loaded === false ? "neutral" : "neutral"}>{b.loaded ? "Loaded" : b.loaded === false ? "Unloaded" : "?"}</Pill>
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

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-[var(--faint)]">{k}</dt>
      <dd className="num text-sm text-[var(--text)]">{v}</dd>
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

function LiveText({ v }: { v?: { state: Live; panoramas: number; storage: string } }) {
  if (!v || v.state === "unknown") return <span>not read yet</span>;
  if (v.state === "live") return <span className="text-[var(--green)]">Live · {num(v.panoramas)} panos</span>;
  if (v.state === "unloaded") return <span className="text-[var(--amber)]">Unloaded · {v.storage}</span>;
  return <span>Empty</span>;
}

// Running tasks as cards: a large bar (striped while IVION gives no
// percentage), how long it has run, its datasets, and the project.
function ProcessingNow({ runningTasks, dmTasks, now }: { runningTasks: { s: Site; t: Task }[]; dmTasks: Site[]; now: number }) {
  const n = runningTasks.length + dmTasks.length;
  const c = TONE.amber;
  return (
    <Panel className="relative mb-5 overflow-hidden p-0">
      <span aria-hidden className="absolute inset-x-0 top-0 h-[3px]" style={{ backgroundColor: c }} />
      <div className="flex items-center justify-between gap-3 px-4 py-3" style={{ background: `linear-gradient(180deg, color-mix(in srgb, ${c} 10%, transparent), transparent)` }}>
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <span className="relative flex h-2.5 w-2.5">
            {n > 0 && <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 motion-reduce:hidden" style={{ backgroundColor: c }} />}
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ backgroundColor: n ? c : "var(--faint)" }} />
          </span>
          Processing now
        </h2>
        <span className="text-xs text-[var(--muted)]">{n ? `${n} running · these sites are read again every 5 minutes` : "Nothing is processing in IVION"}</span>
      </div>
      {n > 0 && (
        <div className="grid gap-3 p-4 pt-1 md:grid-cols-2 2xl:grid-cols-3">
          {runningTasks.map(({ s, t }) => {
            const ran = t.startedAt ? Math.max(0, now - Date.parse(t.startedAt)) : null;
            const ranText = ran == null ? t.duration || "running" : ran < 3600000 ? `${Math.round(ran / 60000)} min` : `${(ran / 3600000).toFixed(1)} h`;
            return (
              <div key={s.name + t.name} className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/40 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <SiteName s={s} />
                    <p className="mt-0.5 truncate text-xs text-[var(--muted)]" title={t.name}>{t.name}</p>
                  </div>
                  <Pill tone="amber">{t.status}</Pill>
                </div>
                <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
                  {t.percent != null ? (
                    <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.max(3, t.percent)}%`, backgroundColor: c }} />
                  ) : (
                    <div className="iv-stripes h-full w-full rounded-full" />
                  )}
                </div>
                <div className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-[var(--muted)]">
                  <span>{t.percent != null ? <span className="num text-[var(--text)]">{Math.round(t.percent)}%</span> : "In progress"} · running {ranText}</span>
                  <span>started {when(t.startedAt)}</span>
                </div>
                <p className="mt-1 text-xs text-[var(--faint)]">
                  {t.datasets ?? t.datasetNames?.length ?? "?"} datasets{t.size ? ` · ${t.size}` : ""}
                  {t.datasetNames && t.datasetNames.length > 0 && `: ${t.datasetNames.slice(0, 3).map((x) => x.split(" ")[0]).join(", ")}${t.datasetNames.length > 3 ? " …" : ""}`}
                </p>
              </div>
            );
          })}
          {dmTasks.map((s) => (
            <div key={"dm" + s.name} className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/40 p-4">
              <div className="flex items-start justify-between gap-3">
                <SiteName s={s} />
                <Pill tone="blue">Dataset management</Pill>
              </div>
              <ul className="mt-1 space-y-0.5 text-xs text-[var(--muted)]">
                {dmRunning(s).slice(0, 4).map((x, i) => (
                  <li key={i} className="truncate">{dmText(x)}</li>
                ))}
              </ul>
              <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
                {pctIn(dmRunning(s).join(" ")) != null ? (
                  <div className="h-full rounded-full" style={{ width: `${pctIn(dmRunning(s).join(" "))}%`, backgroundColor: TONE.blue }} />
                ) : (
                  <div className="iv-stripes h-full w-full rounded-full" />
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <style>{`.iv-stripes{background-image:repeating-linear-gradient(-45deg,color-mix(in srgb,var(--amber) 85%,transparent) 0 10px,color-mix(in srgb,var(--amber) 45%,transparent) 10px 20px);background-size:28px 28px;animation:ivstripes 1s linear infinite}@keyframes ivstripes{from{background-position:0 0}to{background-position:28px 0}}@media (prefers-reduced-motion: reduce){.iv-stripes{animation:none}}`}</style>
    </Panel>
  );
}

// A finished task; opened, the datasets it processed (from the task's own
// list, or else the site's datasets processed in the task's time).
function TaskRow({ s, t, now, open, onToggle }: { s: Site; t: Task; now: number; open: boolean; onToggle: () => void }) {
  const start = Date.parse(t.startedAt || "");
  const recs = t.datasetNames?.length
    ? s.ledger.filter((r) => inList(t.datasetNames, r))
    : s.ledger.filter((r) => r.processedAt && Number.isFinite(start) && Date.parse(r.processedAt) >= start - 3600000 && Date.parse(r.processedAt) <= start + 3 * DAY);
  const pano = recs.reduce((a, r) => a + (r.panoramas || 0), 0);
  const nNew = recs.filter((r) => fresh(r.processedSeen || r.firstSeen, now)).length;
  const ok = t.status === "FINISHED";
  return (
    <div>
      <button type="button" onClick={onToggle} aria-expanded={open} className="block w-full px-4 py-3 text-left hover:bg-[var(--surface-2)]">
        <div className="flex items-baseline justify-between gap-3">
          <span className="flex min-w-0 items-center gap-1.5">
            {open ? <ChevronDown size={14} className="shrink-0 text-[var(--faint)]" /> : <ChevronRight size={14} className="shrink-0 text-[var(--faint)]" />}
            <SiteName s={s} />
          </span>
          <Pill tone={ok ? "green" : "red"}>{t.status}</Pill>
        </div>
        <p className="mt-0.5 truncate pl-5 text-xs text-[var(--muted)]" title={t.name}>{t.name}</p>
        <p className="pl-5 text-xs text-[var(--faint)]">
          started {when(t.startedAt)}
          {t.duration ? `, took ${t.duration}` : ""} · {t.datasets ?? recs.length} datasets{pano ? ` · ${num(pano)} panos` : ""}
          {t.size ? ` · ${t.size}` : ""}
          {nNew ? <span className="ml-2 text-[var(--accent)]">{nNew} new</span> : null}
        </p>
      </button>
      {open && (
        <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)] bg-[var(--bg)]/40 pl-9 pr-4 text-xs">
          {recs.length ? (
            recs.map((r) => (
              <li key={r.key} className="py-2">
                <RecLine r={r} s={s} now={now} />
              </li>
            ))
          ) : (
            <li className="py-2 text-[var(--faint)]">{(t.datasetNames || []).map((x) => x.split(" ")[0]).join(", ") || "Its datasets are read with SyncHub 0.10 on the next round."}</li>
          )}
        </ul>
      )}
    </div>
  );
}
