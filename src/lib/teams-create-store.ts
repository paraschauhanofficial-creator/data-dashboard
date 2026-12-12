import { readJson, writeJson } from "@/lib/synchub-store";
import { CREATOR_ACCOUNT, MAIN_ACCOUNT, type TeamPerson, type TeamJobView } from "@/lib/teams-create-defaults";

// Teams that SyncHub is asked to create. Part 1 ("create") is done by SyncHub
// in the Chrome profile signed in to Teams as the creator account; part 2
// ("channels") by SyncHub in the main profile.

export type TeamJob = TeamJobView & {
  kind: "single" | "parent" | "channel";
  teamMembers: TeamPerson[];
  channels: { name: string; members: TeamPerson[]; tracker?: string }[];
  startedAt?: string;
  log: string[];
};

const FILE = "teams-create.json";
// A run reports every step; one silent this long has stopped (browser closed,
// computer asleep). Long runs that keep reporting are not cut off.
const STUCK_MS = 20 * 60 * 1000;
const MAX_RUN_MS = 2 * 60 * 60 * 1000;

export const accountFor = (status: TeamJob["status"]) =>
  status === "create" ? CREATOR_ACCOUNT : status === "channels" ? MAIN_ACCOUNT : null;

export async function getJobs(): Promise<TeamJob[]> {
  const store = await readJson<{ jobs: TeamJob[] }>(FILE, { jobs: [] });
  const jobs = Array.isArray(store.jobs) ? store.jobs : [];
  let changed = false;
  for (const j of jobs) {
    const last = Date.parse(j.updatedAt || j.startedAt || "") || 0;
    const began = Date.parse(j.startedAt || "") || last;
    if ((j.status === "creating" || j.status === "adding") && (Date.now() - last > STUCK_MS || Date.now() - began > MAX_RUN_MS)) {
      j.status = "failed";
      j.updatedAt = new Date().toISOString();
      j.result = {
        ...(j.result || emptyResult()),
        error: "SyncHub stopped part-way. Check the team in Teams before trying again.",
      };
      changed = true;
    }
  }
  if (changed) await saveJobs(jobs);
  return jobs;
}

export async function saveJobs(jobs: TeamJob[]) {
  await writeJson(FILE, { jobs: jobs.slice(-40) });
}

export const emptyResult = (): NonNullable<TeamJobView["result"]> => ({
  added: [],
  already: [],
  notFound: [],
  ambiguous: [],
  failed: [],
});

export function viewOf(j: TeamJob): TeamJobView & { log: string[]; channels: { name: string; tracker?: string }[] } {
  return {
    id: j.id,
    no: j.no,
    teamName: j.teamName,
    status: j.status,
    createdAt: j.createdAt,
    updatedAt: j.updatedAt,
    step: j.step,
    result: j.result,
    log: j.log.slice(-30),
    channels: j.channels.map((c) => ({ name: c.name, tracker: c.tracker })),
  };
}
