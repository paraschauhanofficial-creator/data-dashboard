import { readJson, writeJson } from "@/lib/synchub-store";
import type { TeamsPost } from "@/lib/timetracking-teams";

// One Teams post at a time: the dashboard queues it, SyncHub picks it up at
// its next check-in (about once a minute), types it into Teams through the
// user's signed-in browser, and reports back here.

export type TeamsChannel = { team: string; channel: string };

// The channel the report goes to. For now the test channel; switch to the
// managers' channel once the post is final.
export const REPORT_CHANNEL: TeamsChannel = {
  team: "BIMstream Projects",
  channel: "Digital Delivery Formats",
};

export type TeamsJob = {
  id: string;
  status: "queued" | "posting" | "posted" | "failed";
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  channel: TeamsChannel;
  posts: TeamsPost[]; // one, or several numbered posts for a long report
  result?: { tagged: string[]; untagged: string[]; error?: string };
};

const FILE = "teams-post.json";
// A post SyncHub started but never finished is given up after this long, so
// it is never typed twice.
export const POSTING_TIMEOUT_MS = 10 * 60 * 1000;

export async function getJob(): Promise<TeamsJob | null> {
  const job = await readJson<TeamsJob | null>(FILE, null);
  if (job && job.status === "posting" && job.startedAt && Date.now() - Date.parse(job.startedAt) > POSTING_TIMEOUT_MS) {
    job.status = "failed";
    job.finishedAt = new Date().toISOString();
    job.result = { tagged: [], untagged: [], error: "SyncHub did not finish posting. Check the channel before trying again." };
    await writeJson(FILE, job);
  }
  return job;
}

export async function saveJob(job: TeamsJob) {
  await writeJson(FILE, job);
}
