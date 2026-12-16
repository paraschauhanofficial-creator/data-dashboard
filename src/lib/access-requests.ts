import { readJson, writeJson } from "@/lib/synchub-store";

// Requests to use the dashboard, sent from the login page by people with a
// BIMstream Inc email. An admin sees them on the Admin page and either creates
// the account (with a password the admin gives the person) or declines.
// Stored in the private "synchub" bucket: only the server reads or writes it.

export type AccessRequest = {
  id: string;
  email: string; // lower case, always @bimstream.com
  name: string;
  at: string; // when asked (ISO)
  status: "pending" | "created" | "declined";
  handledAt?: string;
  handledBy?: string; // admin's email
};

const FILE = "access-requests.json";
const KEEP_HANDLED = 50; // handled requests kept for the record
export const MAX_PENDING = 100; // a flood of requests can't grow the file without end

export const BIMSTREAM_EMAIL = /^[a-z0-9._%+-]+@bimstream\.com$/;

export async function getRequests(): Promise<AccessRequest[]> {
  const s = await readJson<{ requests?: AccessRequest[] }>(FILE, {});
  return Array.isArray(s.requests) ? s.requests : [];
}

export async function saveRequests(list: AccessRequest[]) {
  const pending = list.filter((r) => r.status === "pending");
  const handled = list
    .filter((r) => r.status !== "pending")
    .sort((a, b) => (b.handledAt || b.at).localeCompare(a.handledAt || a.at))
    .slice(0, KEEP_HANDLED);
  await writeJson(FILE, { requests: [...pending, ...handled] });
}

export async function pendingRequests(): Promise<AccessRequest[]> {
  return (await getRequests()).filter((r) => r.status === "pending");
}
