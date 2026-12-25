import { readJson, writeJson } from "@/lib/synchub-store";
import { getTijoriStore } from "@/lib/timetracking";
import { getManual } from "@/lib/project-manual";

// Oversight → Board: every project on the Production Tracker, as a row of
// stages from Awaiting Data to Delivered, with what it is waiting for and its
// key dates. Sub-projects under their main project.
//
// Stages come from Tijori (status), IVION (data in IVION) and the project
// drives (data downloaded). Any stage can be set by hand (older projects whose
// data came before IVION, or a sub-project already done): a hand-set "done"
// also counts every stage before it as done.

export { BOARD_STAGES } from "@/lib/board-types";
export type { BoardStageKey, CellState, Cell, BoardRow, BoardData } from "@/lib/board-types";
import { BOARD_STAGES, type BoardStageKey, type Cell, type BoardRow, type BoardData } from "@/lib/board-types";

type Overrides = Record<string, Partial<Record<BoardStageKey, { state: "done" | "na"; by: string; at: string }>>>;
const FILE = "board-overrides.json";

export async function getOverrides(): Promise<Overrides> {
  return readJson<Overrides>(FILE, {});
}
export async function setOverride(no: string, stage: BoardStageKey, state: "done" | "na" | null, by: string) {
  const o = await getOverrides();
  const cur = (o[no] ||= {});
  if (state) cur[stage] = { state, by, at: new Date().toISOString() };
  else delete cur[stage];
  if (!Object.keys(cur).length) delete o[no];
  await writeJson(FILE, o);
}

const mainOf = (no: string) => no.split(/[-.]/)[0];

// Where a project is now: the first stage not done. Once Tijori says it is
// past Awaiting Data, the data stages (IVION, drives) still show their own
// state but do not hold the marker: Tijori's stage does.
function currentStage(cells: Record<BoardStageKey, Cell>, awaiting: boolean): number {
  const open = (i: number) => !["done", "na"].includes(cells[BOARD_STAGES[i].key].state);
  for (let i = 0; i < BOARD_STAGES.length; i++) {
    const dataStage = BOARD_STAGES[i].key === "ivion" || BOARD_STAGES[i].key === "downloaded";
    if (open(i) && (!dataStage || awaiting)) return i;
  }
  return BOARD_STAGES.length;
}
const AWAIT = /await/i;
const PROD_DONE = /production\s*done|qc|review/i;
const DELIVERED = /deliver/i;
const IN_PROD = /production|progress/i;
const DAY = 86_400_000;
const dateMs = (s?: string) => {
  if (!s) return 0;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : 0;
};

// What the saved IVION / Data / Time Tracking results say about one project.
type IvCounts = { total: number; failed: number; uploading: number; ready: number; processing: number; processed: number; added: number; bundled: number };
type IvDataset = { name: string; state: string; recordedAt: string | null; firstSeen: string | null };
type IvProject = { no: string; counts: IvCounts; subs: IvProject[]; sites?: { datasets?: IvDataset[] }[] };
type DataProject = { no: string; folders: string[]; unit: { files: number; state: string; missing: { name: string }[] } };

// IVION datasets that are not processed yet (still coming in IVION).
const IN_FLIGHT = new Set(["uploading", "ready", "processing"]); // failed uploads are listed in "waiting", not held as new data
const STAGE_INDEX = Object.fromEntries(BOARD_STAGES.map((s, i) => [s.key, i])) as Record<BoardStageKey, number>;
type TtProject = { no: string; issues: string[]; evaluated: boolean; teamState?: string };

export async function buildBoard(): Promise<BoardData> {
  const { readOrBuild: readSnapshot } = await import("@/lib/snapshots");
  const [tj, overrides, ivView, dataView, ttView, manual] = await Promise.all([
    getTijoriStore(),
    getOverrides(),
    readSnapshot<{ projects: IvProject[] }>("ivion"),
    readSnapshot<{ projects: DataProject[] }>("data"),
    readSnapshot<{ projects: TtProject[] }>("timetracking"),
    getManual().catch(() => ({ projects: {} }) as Awaited<ReturnType<typeof getManual>>),
  ]);
  const iv = new Map<string, IvCounts>();
  const ivSets = new Map<string, IvDataset[]>();
  for (const p of ivView?.projects || []) {
    iv.set(p.no, p.counts);
    ivSets.set(p.no, (p.sites || []).flatMap((x) => x.datasets || []));
    for (const s of p.subs || []) {
      iv.set(s.no, s.counts);
      ivSets.set(s.no, (s.sites || []).flatMap((x) => x.datasets || []));
    }
  }
  const dv = new Map((dataView?.projects || []).map((p) => [p.no, p]));
  const tv = new Map((ttView?.projects || []).map((p) => [p.no, p]));
  const now = Date.now();

  const rowOf = (r: (typeof tj.rows)[number], isSub: boolean): BoardRow => {
    const status = r.status || "";
    const delivered = DELIVERED.test(status);
    const prodDone = delivered || PROD_DONE.test(status);
    const inProd = prodDone || (IN_PROD.test(status) && !AWAIT.test(status));
    const awaiting = AWAIT.test(status);
    const c = iv.get(r.no);
    const d = dv.get(r.no);
    const t = tv.get(r.no);
    const waiting: string[] = [];

    // Awaiting data
    const cells = {} as Record<BoardStageKey, Cell>;
    cells.awaiting = awaiting ? { state: "current", note: "Tijori: Awaiting Data" } : { state: "done" };
    // Data in IVION
    if (c && c.total) {
      const coming = c.failed + c.uploading + c.ready + c.processing;
      cells.ivion = coming ? { state: "partial", part: (c.total - coming) / c.total, note: `${c.total - coming} of ${c.total} processed` } : { state: "done", note: `${c.total} datasets` };
      if (c.failed) waiting.push(`${c.failed} IVION ${c.failed === 1 ? "upload" : "uploads"} failed`);
      if (c.uploading) waiting.push(`${c.uploading} ${c.uploading === 1 ? "dataset" : "datasets"} uploading to IVION`);
      if (c.ready) waiting.push(`${c.ready} ${c.ready === 1 ? "dataset" : "datasets"} waiting for processing`);
      if (c.processing) waiting.push(`${c.processing} ${c.processing === 1 ? "dataset" : "datasets"} processing in IVION`);
      if (c.processed) waiting.push(`${c.processed} processed, not added to dataset management`);
      if (c.added) waiting.push(`${c.added} in dataset management, not in a bundle`);
    } else cells.ivion = { state: "todo", note: "No data in IVION" };
    // IVION set by hand on the Projects page: done, or not needed.
    const hand = manual.projects[r.no];
    if (hand?.ivion) cells.ivion = hand.ivion.state === "na" ? { state: "na", note: `Not needed (set by ${hand.ivion.by})` } : { state: "done", note: `Done (set by ${hand.ivion.by})` };
    // Data downloaded (project drives)
    if (d && d.unit.files > 0) {
      const miss = d.unit.missing?.length || 0;
      cells.downloaded = d.unit.state === "missing" && miss ? { state: "partial", note: `${miss} IVION ${miss === 1 ? "dataset" : "datasets"} not on the drive` } : { state: "done", note: `${d.unit.files} files` };
      if (d.unit.state === "missing" && miss && !prodDone) waiting.push(`${miss} IVION ${miss === 1 ? "dataset" : "datasets"} not downloaded to the drive yet`);
    } else cells.downloaded = { state: "todo", note: d?.folders?.length ? "Folder empty" : "Not on the drives yet" };
    // After production is done the data is moved to the deeper archives, so it
    // is no longer on the project drives: the data stages count as done (new
    // data after that is handled below and takes the project back).
    if (prodDone) {
      if (cells.ivion.state !== "done") cells.ivion = { state: "done", note: cells.ivion.state === "todo" ? "Done (production is done)" : `${cells.ivion.note}; production is done` };
      if (cells.downloaded.state !== "done") cells.downloaded = { state: "done", note: "Moved to the archive after production" };
    }
    // Production
    cells.production = prodDone ? { state: "done" } : inProd ? { state: "current", note: status } : { state: "todo" };
    cells.productionDone = prodDone ? { state: "done" } : { state: "todo" };
    cells.delivered = delivered ? { state: "done", note: r.lastDelivered ? `Last ${r.lastDelivered}` : undefined } : prodDone ? { state: "current", note: "Ready to deliver" } : { state: "todo" };
    if (inProd && !prodDone && t?.issues?.length) waiting.push(...t.issues.slice(0, 2).map((x) => `Time tracker: ${x}`));
    // In production with no team in Teams (main projects; sub-projects share it).
    const teamState = hand?.team?.state || t?.teamState;
    if (inProd && !delivered && !isSub && teamState === "none") waiting.push("No team in Teams yet");
    if (inProd && !prodDone && !isSub && teamState === "archived") waiting.push("Its team in Teams is archived");
    if (awaiting && !(c && c.total)) waiting.unshift("Waiting for the scan data");

    // More data after the project moved on (re-scans, extra floors): the
    // project goes back to the stage that data is at, and the later stages
    // count as done only for the earlier data.
    //  - In production: data still processing in IVION, or not on the drive yet.
    //  - Production done / delivered: also data that came in after the last
    //    production or delivery date, until Tijori's date moves past it.
    let newData: BoardRow["newData"];
    const sets = ivSets.get(r.no) || [];
    if (!awaiting && sets.length) {
      const baseline = delivered ? dateMs(r.lastDelivered) : prodDone ? dateMs(r.lastProduction) || dateMs(r.lastDelivered) : 0;
      const missing = new Set((d?.unit.missing || []).map((m) => m.name));
      const arrived = (x: IvDataset) => dateMs(x.firstSeen || undefined) || dateMs(x.recordedAt || undefined);
      // Not on the drives counts as new only before production is done (after
      // that the data is archived on purpose).
      const fresh = sets.filter((x) => IN_FLIGHT.has(x.state) || (!prodDone && missing.has(x.name)) || (baseline > 0 && arrived(x) > baseline));
      // Only when some earlier data exists: if every dataset is new, it is
      // simply the project's data and Tijori's stage stands.
      if (fresh.length && fresh.length < sets.length) {
        const stage: BoardStageKey = fresh.some((x) => IN_FLIGHT.has(x.state)) ? "ivion" : fresh.some((x) => missing.has(x.name)) ? "downloaded" : "production";
        const since = Math.min(...fresh.map(arrived).filter((t) => t > 0));
        newData = { count: fresh.length, total: sets.length, since: since && Number.isFinite(since) ? new Date(since).toISOString() : "", at: stage };
        const part = (sets.length - fresh.length) / sets.length;
        const words = `${fresh.length} new ${fresh.length === 1 ? "dataset" : "datasets"}`;
        const si = STAGE_INDEX[stage];
        BOARD_STAGES.forEach((s, i) => {
          if (i < si) {
            if (cells[s.key].state !== "na") cells[s.key] = { ...cells[s.key], state: "done" };
          } else if (i === si) {
            cells[s.key] = {
              state: "current",
              note: stage === "ivion" ? `${words} coming in IVION` : stage === "downloaded" ? `${words} to download` : `${words} downloaded, to model`,
            };
          } else if (cells[s.key].state === "done" || cells[s.key].state === "current") {
            cells[s.key] = { state: "partial", part, note: `Done for the earlier data (${sets.length - fresh.length} of ${sets.length} datasets)` };
          }
        });
        waiting.unshift(
          stage === "ivion" ? `New data: ${words} in IVION, not processed yet` : stage === "downloaded" ? `New data: ${words} processed, not on the drive yet` : `New data: ${words} on the drive, production to do`
        );
      }
    }

    // Hand-set stages win; a hand-set "done" fills every stage before it.
    const o = overrides[r.no] || {};
    let lastDone = -1;
    BOARD_STAGES.forEach((s, i) => {
      if (o[s.key]?.state === "done") lastDone = i;
    });
    BOARD_STAGES.forEach((s, i) => {
      const m = o[s.key];
      if (m) cells[s.key] = { state: m.state, manual: m, note: m.state === "na" ? "Not needed" : "Set by hand" };
      else if (i < lastDone && cells[s.key].state !== "done") cells[s.key] = { state: "done", note: "Before a stage set by hand" };
    });
    // New data holds the marker at its own stage (unless set by hand past it).
    const auto = currentStage(cells, awaiting);
    const at = newData && !cells[newData.at].manual && STAGE_INDEX[newData.at] < auto ? STAGE_INDEX[newData.at] : auto;
    BOARD_STAGES.forEach((s, i) => {
      if (i === at && cells[s.key].state === "todo") cells[s.key] = { ...cells[s.key], state: "current" };
    });

    const target = dateMs(r.target);
    const daysLeft = target && !delivered ? Math.ceil((target - now) / DAY) : null;
    if (daysLeft != null && daysLeft < 0) waiting.unshift(`Delivery overdue by ${-daysLeft} ${daysLeft === -1 ? "day" : "days"}`);
    else if (daysLeft != null && daysLeft <= 7) waiting.unshift(`Delivery ${daysLeft === 0 ? "today" : `in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}`}`);

    return {
      no: r.no,
      name: r.name || "",
      client: r.client || "",
      status,
      cells,
      at,
      waiting: [...new Set(waiting)].slice(0, 6),
      dates: { added: r.added, planned: r.planned, target: r.target, lastProduction: r.lastProduction, lastDelivered: r.lastDelivered },
      daysLeft,
      team: { pm: r.pm, arch: r.arch, mep: r.mep, qc: r.qc },
      subs: [],
      isSub,
      newData,
    };
  };

  // Main projects with their sub-projects (a sub-project whose main is not on
  // the tracker gets a main row from the Projects list, or stands alone).
  const rows = tj.rows.filter((r) => r.no);
  const mains = new Map<string, BoardRow>();
  for (const r of rows.filter((x) => mainOf(x.no) === x.no)) mains.set(r.no, rowOf(r, false));
  for (const r of rows.filter((x) => mainOf(x.no) !== x.no)) {
    const m = mainOf(r.no);
    if (!mains.has(m)) {
      const p = tj.projects.find((x) => x.no === m);
      const parent = rowOf({ no: m, name: p?.name || r.name, client: p?.client || r.client, status: p?.status || r.status, added: p?.added }, false);
      mains.set(m, { ...parent, waiting: [] });
    }
    mains.get(m)!.subs.push(rowOf(r, true));
  }
  // A main row with sub-projects: a stage is done when the main and every
  // sub-project have it done; partial when some have.
  for (const m of mains.values()) {
    if (!m.subs.length) continue;
    m.subs.sort((a, b) => a.no.localeCompare(b.no, undefined, { numeric: true }));
    for (const s of BOARD_STAGES) {
      if (m.cells[s.key].manual) continue;
      const all = [m.cells[s.key], ...m.subs.map((x) => x.cells[s.key])].filter((x) => x.state !== "na");
      const done = all.filter((x) => x.state === "done").length;
      if (all.length && done === all.length) m.cells[s.key] = { state: "done", note: `${m.subs.length + 1} of ${m.subs.length + 1}` };
      else if (done > 0 || all.some((x) => x.state === "partial")) {
        const part = all.reduce((n, x) => n + (x.state === "done" ? 1 : x.state === "partial" ? (x.part ?? 0.5) : 0), 0) / all.length;
        m.cells[s.key] = { state: "partial", part, note: `${done} of ${all.length} done` };
      }
    }
    // "Now" is the least advanced of the main project and its sub-projects.
    const aggAt = currentStage(m.cells, [m, ...m.subs].some((x) => AWAIT.test(x.status)));
    m.at = Math.min(aggAt, ...m.subs.map((x) => x.at), m.at);
    if (m.at < BOARD_STAGES.length) {
      const k = BOARD_STAGES[m.at].key;
      if (m.cells[k].state === "todo") m.cells[k] = { ...m.cells[k], state: "current" };
    }
    const fresh = [m, ...m.subs].map((x) => x.newData).filter((x): x is NonNullable<BoardRow["newData"]> => !!x);
    if (fresh.length && !m.newData) {
      const first = fresh.reduce((a, b) => (STAGE_INDEX[b.at] < STAGE_INDEX[a.at] ? b : a));
      m.newData = { ...first, count: fresh.reduce((n, x) => n + x.count, 0), total: fresh.reduce((n, x) => n + x.total, 0) };
    }
    const subWaits = m.subs.flatMap((s) => s.waiting.map((w) => `${s.no}: ${w}`));
    m.waiting = [...m.waiting, ...subWaits].slice(0, 8);
    const left = [m.daysLeft, ...m.subs.map((s) => s.daysLeft)].filter((x): x is number => x != null);
    m.daysLeft = left.length ? Math.min(...left) : null;
  }
  const list = [...mains.values()].sort((a, b) => b.no.localeCompare(a.no, undefined, { numeric: true }));
  return {
    updatedAt: new Date().toISOString(),
    rows: list,
    clients: [...new Set(list.map((r) => r.client).filter(Boolean))].sort(),
  };
}
