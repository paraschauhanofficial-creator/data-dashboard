import { NextResponse } from "next/server";
import { authorize } from "@/lib/synchub-store";
import { buildTimeTracking } from "@/lib/timetracking";
import { buildIvion } from "@/lib/ivion";
import { getJobs } from "@/lib/teams-create-store";
import { getJob as getPostJob } from "@/lib/teams-post-store";
import { getNotes } from "@/lib/notifications";

export const dynamic = "force-dynamic";

const DAY = 86400000;
const DONE = /^(FINISHED|FAILED|CANCEL+ED|ABORTED|ERROR|DONE|COMPLETED|SUCCESS|STOPPED)$/;
// Day key in India time, e.g. "2026-12-12".
const istDay = (ms: number) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);

// Everything the Dashboard shows, already summed up: Tijori projects and their
// Teams, IVION (pipeline, processing, last 14 days), team creation, the
// Teams report, and the latest notifications.
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  const now = Date.now();
  const [tt, iv, jobs, post, notes] = await Promise.all([
    buildTimeTracking().catch(() => null),
    buildIvion().catch(() => null),
    getJobs().catch(() => []),
    getPostJob().catch(() => null),
    getNotes().catch(() => []),
  ]);

  // ---- Tijori projects and Teams ------------------------------------------
  const projects = (tt?.projects || []).filter((p) => p.source !== "archive" && !p.parent);
  const byStatus: Record<string, number> = {};
  for (const p of projects) {
    const s = p.status || p.projectStatus || "Unknown";
    byStatus[s] = (byStatus[s] || 0) + 1;
  }
  const working = projects.filter((p) => /production|awaiting|hold|progress/i.test(p.status || ""));
  const teams = { active: 0, archived: 0, none: 0, unknown: 0 };
  for (const p of projects) teams[p.teamState] = (teams[p.teamState] || 0) + 1;
  const evaluated = projects.filter((p) => p.evaluated);
  const recentProjects = projects
    .filter((p) => p.added && now - Date.parse(p.added) < 21 * DAY)
    .sort((a, b) => Date.parse(b.added || "") - Date.parse(a.added || ""))
    .slice(0, 6)
    .map((p) => ({ no: p.no, name: p.name, client: p.client, status: p.status, added: p.added, teamState: p.teamState }));
  const noTeamWorking = working.filter((p) => p.teamState === "none").map((p) => ({ no: p.no, name: p.name, status: p.status })).slice(0, 8);

  // ---- IVION ---------------------------------------------------------------
  const sites = (iv?.sites || []).filter((s) => !s.gone);
  const stage = { uploading: 0, ready: 0, processing: 0, processed: 0, dm: 0, added: 0 };
  const key = (n: string) => {
    const m = (n || "").match(/(\S+)\s+(\d{4}-\d{2}-\d{2}_\d{2}\.\d{2}\.\d{2})/);
    return m ? `${m[1]}|${m[2]}`.toLowerCase() : (n || "").toLowerCase();
  };
  let live = 0, unloaded = 0, empty = 0;
  for (const u of Object.values(iv?.usage?.sites || {})) {
    if (u.panoramas > 0) live++;
    else if (/[1-9]/.test(u.storage)) unloaded++;
    else empty++;
  }
  const days: Record<string, { uploaded: number; processed: number }> = {};
  for (let i = 13; i >= 0; i--) days[istDay(now - i * DAY)] = { uploaded: 0, processed: 0 };
  const running: { site: string; project?: string; no?: string; task: string; startedAt?: string | null; duration?: string | null; percent?: number | null; datasets?: number }[] = [];
  let loadedBundles = 0, loadedPanos = 0, finishedTasks7d = 0, aligned = 0;
  for (const s of sites) {
    const d = s.detail;
    const tasksRunning = (d?.tasks || []).filter((t) => t.status && !DONE.test(t.status));
    for (const t of tasksRunning)
      running.push({ site: s.name, project: s.link?.name, no: s.link?.no, task: t.name, startedAt: t.startedAt, duration: t.duration, percent: t.percent, datasets: t.datasets });
    finishedTasks7d += (d?.tasks || []).filter((t) => DONE.test(t.status) && t.startedAt && now - Date.parse(t.startedAt) < 7 * DAY).length;
    const loaded = (d?.bundles || []).filter((b) => b.loaded === true);
    loadedBundles += loaded.length;
    loadedPanos += loaded.reduce((a, b) => a + (b.panoramas || 0), 0);
    let open = false;
    const tasks = d?.tasks || [];
    const known = tasks.some((t) => t.datasetNames);
    const unb = new Set((d?.unbundledNames || []).map(key));
    for (const r of (s.ledger || []).filter((x) => !x.gone)) {
      let st: keyof typeof stage | null;
      const k = key(r.name);
      if (r.processedAt || r.status) st = (r.status || "").startsWith("ADDED") ? (unb.has(k) ? "dm" : "added") : "processed";
      else if (/INCOMPLETE|VALIDAT|UPLOADING|PENDING/.test((r.uploadStatus || "").toUpperCase())) st = "uploading";
      else if (known) {
        const inTask = tasks.filter((t) => (t.datasetNames || []).some((n) => key(n) === k));
        st = inTask.some((t) => t.status && !DONE.test(t.status)) ? "processing" : inTask.length ? null : "ready";
      } else st = tasksRunning.length ? "processing" : "ready";
      if (!st) continue; // processed earlier, its processed data removed
      stage[st]++;
      if (st !== "added") open = true;
      const rec = Date.parse(r.recordedAt || "");
      if (Number.isFinite(rec) && days[istDay(rec)]) days[istDay(rec)].uploaded++;
      const pr = Date.parse(r.processedAt || "");
      if (Number.isFinite(pr) && days[istDay(pr)]) days[istDay(pr)].processed++;
    }
    const latestAdded = Math.max(0, ...(s.ledger || []).filter((r) => (r.status || "").startsWith("ADDED")).map((r) => Date.parse(r.processedAt || "") || 0));
    if (loaded.length && !tasksRunning.length && !open && s.lastPublished && Date.parse(s.lastPublished) >= latestAdded) aligned++;
  }
  const ivion = iv
    ? {
        readAt: iv.sitesReadAt || null,
        scan: iv.scan,
        sites: sites.length,
        published: sites.filter((s) => s.lastPublished).length,
        newToday: sites.filter((s) => s.firstSeen !== "initial" && now - Date.parse(s.firstSeen) < DAY).length,
        linked: sites.filter((s) => s.link).length,
        stage,
        live,
        unloaded,
        empty,
        usageReadAt: iv.usage?.readAt || null,
        running,
        finishedTasks7d,
        loadedBundles,
        loadedPanos,
        aligned,
        instance: iv.instance,
        days: Object.entries(days).map(([day, v]) => ({ day, ...v })),
      }
    : null;

  // ---- Processes -----------------------------------------------------------
  const teamJobs = jobs
    .slice(-6)
    .reverse()
    .map((j) => ({ id: j.id, no: j.no, teamName: j.teamName, status: j.status, step: j.step, updatedAt: j.updatedAt, issues: (j.result?.notFound.length || 0) + (j.result?.ambiguous.length || 0) + (j.result?.failed.length || 0) }));

  return NextResponse.json({
    now: new Date(now).toISOString(),
    tijori: {
      updatedAt: tt?.tijoriUpdatedAt || null,
      total: projects.length,
      working: working.length,
      byStatus,
      recentProjects,
      trackers: {
        evaluated: evaluated.length,
        complete: evaluated.filter((p) => p.complete).length,
        withIssues: evaluated.filter((p) => p.issues.length).length,
        noTracker: evaluated.filter((p) => !p.tracker).length,
        hours: Math.round(projects.reduce((a, p) => a + (p.totalHours || 0), 0)),
        readAt: tt?.lastScanAt || null,
      },
    },
    teams: { ...teams, readAt: tt?.teamsReadAt || null, noTeamWorking, noTeamWorkingCount: working.filter((p) => p.teamState === "none").length },
    ivion,
    teamJobs,
    post: post ? { status: post.status, finishedAt: post.finishedAt || post.createdAt, error: post.result?.error } : null,
    activity: notes.slice(-10).reverse(),
  });
}
