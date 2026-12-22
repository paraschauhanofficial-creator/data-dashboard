import { NextResponse } from "next/server";
import { authorize, getPresence } from "@/lib/synchub-store";
import { getNotes } from "@/lib/notifications";
import { getIvionStoreRecent } from "@/lib/ivion";
import { getJobs } from "@/lib/teams-create-store";
import { getJob as getPostJob } from "@/lib/teams-post-store";
import { SYNCHUB_VERSION } from "@/lib/synchub-package";
import { getMomStore, CLAIM_MS } from "@/lib/mom-store";
import { pendingRequests } from "@/lib/access-requests";
import { deliveryRisks } from "@/lib/pipeline";
import { isStaleIvionNote } from "@/lib/ivion";

export const dynamic = "force-dynamic";

type Alert = { id: string; level: "info" | "warning" | "error"; title: string; body?: string; href?: string };
type Process = { id: string; kind: string; title: string; step?: string; done?: number; total?: number; href?: string };

const ONLINE_MS = 3 * 3600_000; // SyncHub checks in at least every 2 hours
const SOURCE: Record<string, string> = { tijori: "Tijori", navvis: "IVION", teams: "Teams" };
const newer = (a?: string, b?: string) => {
  if (!a || !b) return false;
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

// The navbar's bell and process indicator: stored notifications, plus what
// is true right now (SyncHub offline or out of date, a source signed out,
// and every process that is running).
// Cached apart for admins and others: admins also see access requests.
const lastAnswer: Record<"admin" | "staff", { at: number; body: unknown } | null> = { admin: null, staff: null };

export async function GET(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return NextResponse.json({ error: "Unauthorized" }, { status: auth.status ?? 401 });
  // Every open page asks; the same answer serves all of them for 60 s.
  const who = auth.admin ? "admin" : "staff";
  const cached = lastAnswer[who];
  if (cached && Date.now() - cached.at < 60_000) return NextResponse.json(cached.body);
  const now = Date.now();
  const [notes, presence, ivion, jobs, post, mom, asking, risky] = await Promise.all([
    getNotes(),
    getPresence(),
    getIvionStoreRecent().catch(() => null),
    getJobs().catch(() => []),
    getPostJob().catch(() => null),
    getMomStore().catch(() => null),
    auth.admin ? pendingRequests().catch(() => []) : Promise.resolve([]),
    deliveryRisks().catch(() => []),
  ]);

  const alerts: Alert[] = [];
  // Deliveries overdue or likely to miss their target (from the Pipeline).
  const overdue = risky.filter((x) => x.risk?.level === "overdue");
  const atRisk = risky.filter((x) => x.risk?.level === "risk");
  const name = (x: (typeof risky)[number]) => `${x.no} ${x.name}`;
  if (overdue.length)
    alerts.push({
      id: "deliveries-overdue",
      level: "error",
      title: `${overdue.length} ${overdue.length === 1 ? "delivery is" : "deliveries are"} overdue`,
      body: overdue.slice(0, 3).map(name).join(", ") + (overdue.length > 3 ? ` and ${overdue.length - 3} more` : ""),
      href: "/pipeline",
    });
  if (atRisk.length)
    alerts.push({
      id: "deliveries-at-risk",
      level: "warning",
      title: `${atRisk.length} ${atRisk.length === 1 ? "delivery is" : "deliveries are"} at risk`,
      body: atRisk.slice(0, 3).map((x) => `${name(x)}: ${x.risk!.why}`).join(" · ") + (atRisk.length > 3 ? ` and ${atRisk.length - 3} more` : ""),
      href: "/pipeline",
    });
  // Admins only: people waiting for a dashboard account.
  if (asking.length)
    alerts.push({
      id: "access-requests",
      level: "warning",
      title: `${asking.length} ${asking.length === 1 ? "person is" : "people are"} asking for access`,
      body: asking.slice(0, 3).map((x) => `${x.name} (${x.email})`).join(", ") + (asking.length > 3 ? ` and ${asking.length - 3} more` : "") + ". Create their password on the Admin page.",
      href: "/admin",
    });
  const online = !!presence.lastSeen && now - Date.parse(presence.lastSeen) < ONLINE_MS;
  if (!online)
    alerts.push({
      id: "synchub-offline",
      level: "error",
      title: "SyncHub is offline",
      body: presence.lastSeen ? `Last seen ${new Date(presence.lastSeen).toLocaleString("en-GB", { timeZone: "Asia/Kolkata" })}. Open Chrome with SyncHub on your main profile.` : "SyncHub has not checked in yet.",
      href: "/synchub",
    });
  else {
    for (const [k, st] of Object.entries(presence.sources || {}))
      if (st === "out") alerts.push({ id: `src-${k}`, level: "warning", title: `${SOURCE[k] || k} is signed out in SyncHub`, body: "Open it in Chrome and sign in, so SyncHub can read it.", href: "/synchub" });
    if (newer(SYNCHUB_VERSION, presence.version))
      alerts.push({ id: "synchub-update", level: "info", title: `SyncHub ${SYNCHUB_VERSION} is available`, body: `Running ${presence.version}. Update it on the SyncHub page, then reload SyncHub in Chrome.`, href: "/synchub" });
  }

  const processes: Process[] = [];
  if (online && presence.syncing)
    processes.push({ id: "sync", kind: "sync", title: "SyncHub sync", step: presence.progress?.step, done: presence.progress?.done, total: presence.progress?.total, href: "/synchub" });
  const scan = ivion?.scan;
  if (scan && scan.kind === "full" && scan.startedAt && !scan.finishedAt && now - Date.parse(scan.startedAt) < 3 * 3600_000)
    processes.push({ id: "ivion-scan", kind: "ivion", title: "Reading IVION", step: "Every site's tasks, data and bundles", done: scan.done, total: scan.total, href: "/ivion" });
  if (ivion) {
    const DONE = /^(FINISHED|FAILED|CANCEL+ED|ABORTED|ERROR|DONE|COMPLETED|SUCCESS|STOPPED)$/;
    for (const [site, d] of Object.entries(ivion.details)) {
      if (ivion.sites[site]?.gone) continue;
      for (const t of d.tasks.filter((x) => x.status && !DONE.test(x.status)))
        processes.push({ id: `iv-${site}-${t.name}`, kind: "ivion-task", title: `IVION processing: ${site}`, step: `${t.name} · ${t.status}${t.duration ? ` · ${t.duration}` : ""}`, done: t.percent ?? undefined, total: t.percent != null ? 100 : undefined, href: "/ivion" });
    }
  }
  for (const j of jobs.filter((x) => !["done", "failed"].includes(x.status)))
    processes.push({ id: `tc-${j.id}`, kind: "teams-create", title: `Creating team: ${j.teamName}`, step: j.step, href: "/time-tracking" });
  if (post && (post.status === "queued" || post.status === "posting"))
    processes.push({ id: `tp-${post.id}`, kind: "teams-post", title: "Posting the report on Teams", step: post.status === "queued" ? "Waiting for SyncHub" : "Typing the post in Teams", href: "/time-tracking" });

  for (const d of Object.values(mom?.days || {})) {
    if (d.status === "working" && d.claimedAt && now - Date.parse(d.claimedAt) < CLAIM_MS)
      processes.push({ id: `mom-${d.date}`, kind: "mom", title: `Making ${(d.fileName || "the MOM").replace(/\.docx$/, "")}`, step: d.step || "Reading the recap", href: "/mom" });
  }
  // Old false "datasets uploaded/processed" alerts are left out.
  const shown = notes.filter((n) => !isStaleIvionNote(n, ivion));
  const body = { notes: shown.slice(-150).reverse(), alerts, processes, now: new Date(now).toISOString() };
  lastAnswer[who] = { at: now, body };
  return NextResponse.json(body);
}
