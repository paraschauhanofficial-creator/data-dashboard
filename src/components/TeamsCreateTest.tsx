"use client";

import { useCallback, useEffect, useState } from "react";
import { FlaskConical } from "lucide-react";
import Button from "@/components/ui/Button";
import { authFetch } from "@/lib/auth-fetch";
import { TeamJobReport } from "@/app/time-tracking/CreateTeamPanel";
import type { TeamJobView } from "@/lib/teams-create-defaults";

// Test team creation from start to end without notifying anyone: SyncHub
// makes a team named "P-TEST-SyncHub test … - delete me" from the template
// without copying its members, adds only your two accounts, makes the
// Managers and Modeling and QC channels and uploads a Time Tracker. You
// delete the team in Teams afterwards.
export default function TeamsCreateTest() {
  const [job, setJob] = useState<(TeamJobView & { log?: string[] }) | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await authFetch("/api/teams-create");
    if (!res || !res.ok) return;
    const d = await res.json();
    const tests = (d.jobs || []).filter((j: TeamJobView) => j.no === "TEST");
    setJob(tests.length ? tests[tests.length - 1] : null);
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [load]);

  const running = !!job && !["done", "failed"].includes(job.status);

  async function start() {
    setBusy(true);
    setError("");
    const res = await authFetch("/api/teams-create", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ test: true }) });
    const d = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) setError(d.error || "Could not start the test");
    setBusy(false);
    load();
  }

  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h2 className="text-sm font-semibold">Test team creation</h2>
          <p className="mt-1 text-xs text-[var(--muted)]">
            A full run in Teams where only your own accounts are added, so nobody else is notified. It creates the team from
            Team Template without copying its members, adds the Managers and Modeling and QC channels and uploads a Time
            Tracker. Delete the test team in Teams afterwards.
          </p>
        </div>
        <Button onClick={start} disabled={busy || running}>
          <FlaskConical size={15} />
          {running ? "Test running…" : "Make a test team"}
        </Button>
      </div>
      {error && <p className="mt-3 text-xs text-[var(--red)]">{error}</p>}
      {job && (
        <div className="mt-4">
          <TeamJobReport job={job} />
        </div>
      )}
    </section>
  );
}
