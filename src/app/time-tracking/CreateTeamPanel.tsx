"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { authFetch } from "@/lib/auth-fetch";
import {
  CREATOR_ACCOUNT,
  MAIN_ACCOUNT,
  TEMPLATE_TEAM,
  defaultPlan,
  manualChannelPlan,
  manualTeamPlan,
  noEndDot,
  subChannelPlan,
  type Role,
  type TeamJobView,
  type TeamPerson,
  type TeamPlan,
} from "@/lib/teams-create-defaults";

type Person = TeamPerson & { off?: boolean };
type Channel = { key: string; name: string; on: boolean; members: Person[]; tracker?: string; noTracker?: boolean };
// manual: made by hand (the project is not in Tijori, or Tijori is behind).
export type PanelPlan = Omit<TeamPlan, "channels" | "teamMembers"> & { teamMembers: Person[]; channels: Channel[]; manual?: boolean };

// The plan a panel starts from (kept by the page, so edits survive refreshes).
export const startPlan = (p: ProjectLike, subs: ProjectLike[]): PanelPlan => defaultPlan(p, subs) as PanelPlan;
export const startChannelPlan = (p: ProjectLike & { teamName: string }): PanelPlan => subChannelPlan(p) as PanelPlan;

type ProjectLike = {
  no: string;
  name?: string;
  client?: string;
  team: { arch?: string; mep?: string; qc?: string; pm?: string };
};

const field =
  "h-8 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-sm text-[var(--text)] focus:border-[var(--accent)] focus:outline-none";

// The people of one list: tick to keep, choose Owner or Member, add someone.
function PeopleList({ people, onChange }: { people: Person[]; onChange: (p: Person[]) => void }) {
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("member");
  const add = () => {
    const n = name.trim();
    if (!n) return;
    const email = /@/.test(n) ? n : undefined;
    onChange([...people, { name: n, email, role, from: "Added by you" }]);
    setName("");
  };
  return (
    <div>
      <ul className="max-h-72 space-y-0.5 overflow-y-auto pr-1">
        {people.map((x, i) => (
          <li key={x.name + i} className={`flex items-center gap-2 rounded px-1 py-1 text-sm ${x.off ? "opacity-45" : ""}`}>
            <input
              type="checkbox"
              checked={!x.off}
              onChange={() => onChange(people.map((y, j) => (j === i ? { ...y, off: !y.off } : y)))}
              aria-label={`Include ${x.name}`}
              className="h-4 w-4 shrink-0 accent-[var(--accent)]"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate" title={x.email || x.name}>
                {x.name}
              </div>
              {x.from && x.from !== "Default" && <div className="truncate text-[11px] text-[var(--faint)]">{x.from}</div>}
            </div>
            <select
              value={x.role}
              onChange={(e) => onChange(people.map((y, j) => (j === i ? { ...y, role: e.target.value as Role } : y)))}
              className="h-7 shrink-0 rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 text-xs"
              aria-label={`Role for ${x.name}`}
            >
              <option value="owner">Owner</option>
              <option value="member">Member</option>
            </select>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex gap-1.5">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          placeholder="Add a name or email"
          className={field}
        />
        <select
          value={role}
          onChange={(e) => setRole(e.target.value as Role)}
          className="h-8 shrink-0 rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 text-xs"
          aria-label="Role for the person you add"
        >
          <option value="member">Member</option>
          <option value="owner">Owner</option>
        </select>
        <button
          type="button"
          onClick={add}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
          aria-label="Add person"
        >
          <Plus size={15} />
        </button>
      </div>
    </div>
  );
}

export default function CreateTeamPanel({
  plan,
  onPlan: setPlan,
  subsCount,
  confirm,
  onConfirm: setConfirm,
  onClose,
  onQueued,
  layout,
}: {
  layout: "desktop" | "mobile";
  plan: PanelPlan;
  onPlan: (p: PanelPlan) => void;
  subsCount: number;
  confirm: boolean;
  onConfirm: (open: boolean) => void;
  onClose: () => void;
  onQueued: (job: TeamJobView) => void;
}) {
  const [busy, setBusy] = useState(false);
  // The page draws this panel twice (desktop table from 1024 px, phone list
  // below); only the visible one shows the confirmation.
  const wide = typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
  const shown = layout === (wide ? "desktop" : "mobile");
  const [error, setError] = useState<string | null>(null);

  const setChannel = (i: number, c: Partial<Channel>) =>
    setPlan({ ...plan, channels: plan.channels.map((x, j) => (j === i ? { ...x, ...c } : x)) });
  const kept = (list: Person[]) => list.filter((x) => !x.off).map(({ name, email, role }) => ({ name, email, role }));
  const channelsOn = plan.channels.filter((c) => c.on && c.name.trim());
  const channelOnly = plan.kind === "channel";

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch("/api/teams-create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          no: plan.no,
          teamName: plan.teamName.trim(),
          kind: plan.kind,
          manual: plan.manual || undefined,
          teamMembers: kept(plan.teamMembers),
          channels: channelsOn.map((c) => ({
            name: c.name.trim(),
            members: kept(c.members),
            tracker: c.tracker && !c.noTracker ? c.tracker : undefined,
          })),
        }),
      });
      if (!res) throw new Error("Please sign in again.");
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "The team could not be queued.");
      setConfirm(false);
      onQueued(d.job);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The team could not be queued.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-[var(--accent)]/40 bg-[var(--surface)] p-4" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">
            {channelOnly ? (plan.manual ? "Add a channel" : "Add the sub-project's channel") : "Create the team in Teams"}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {channelOnly
              ? plan.manual
                ? `A private channel (Posts) in this team, added as ${MAIN_ACCOUNT}. If the team already has a channel with this name, SyncHub uses it and only adds missing people.`
                : `A private channel (Posts) in the parent's team, added as ${MAIN_ACCOUNT}. If the team already has a channel for this sub-project, SyncHub uses it and only adds missing people.`
              : `Public team copied from “${TEMPLATE_TEAM}” (channels, team settings, members), created as ${CREATOR_ACCOUNT}. The channels below are then added as ${MAIN_ACCOUNT}.`}{" "}
            Ticked people are added; untick anyone to leave them out.
          </p>
        </div>
        <button onClick={onClose} className="text-[var(--faint)] hover:text-[var(--text)]" aria-label="Close">
          <X size={16} />
        </button>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-[1fr_auto]">
        {channelOnly ? (
          <div className="text-xs text-[var(--muted)]">
            Team
            <div className="mt-1 text-sm text-[var(--text)] [overflow-wrap:anywhere]">{plan.teamName}</div>
          </div>
        ) : (
          <label className="block text-xs text-[var(--muted)]">
            Team name
            <input
              value={plan.teamName}
              onChange={(e) => setPlan({ ...plan, teamName: e.target.value })}
              onBlur={(e) => setPlan({ ...plan, teamName: noEndDot(e.target.value) })}
              className={`${field} mt-1`}
            />
          </label>
        )}
        <div className="text-xs text-[var(--muted)]">
          Kind
          <div className="mt-1 flex h-8 items-center gap-3 text-sm text-[var(--text)]">
            {channelOnly ? (plan.manual ? "Channel added by hand" : "Sub-project channel") : plan.manual ? "Team made by hand (linked by its P-number later)" : plan.kind === "parent" ? `Parent project, ${subsCount} sub-projects` : "Single project"}
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {!channelOnly && (
          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3">
            <div className="mb-2 text-xs font-semibold">Team members (added right after creating)</div>
            <PeopleList people={plan.teamMembers} onChange={(teamMembers) => setPlan({ ...plan, teamMembers })} />
          </div>
        )}
        {plan.channels.map((c, i) => (
          <div key={c.key} className={`rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 ${c.on ? "" : "opacity-60"}`}>
            <div className="mb-2 flex items-center gap-2">
              <input
                type="checkbox"
                checked={c.on}
                onChange={() => setChannel(i, { on: !c.on })}
                aria-label={`Create ${c.name}`}
                className="h-4 w-4 shrink-0 accent-[var(--accent)]"
              />
              <input
                value={c.name}
                onChange={(e) => setChannel(i, { name: e.target.value })}
                onBlur={(e) => setChannel(i, { name: noEndDot(e.target.value) })}
                className="h-7 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 text-xs font-semibold hover:border-[var(--border)] focus:border-[var(--accent)] focus:outline-none"
                aria-label="Channel name"
              />
              <span className="shrink-0 text-[11px] text-[var(--faint)]">Private · Posts</span>
            </div>
            {c.on && c.tracker && (
              <label className="mb-2 flex items-center gap-2 rounded bg-[var(--surface)] px-2 py-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={!c.noTracker}
                  onChange={() => setChannel(i, { noTracker: !c.noTracker })}
                  className="h-4 w-4 shrink-0 accent-[var(--accent)]"
                />
                <span className="min-w-0">
                  Upload <span className="font-medium">{c.tracker}</span> to Shared and add it as a tab
                </span>
              </label>
            )}
            {c.on ? (
              <PeopleList people={c.members} onChange={(members) => setChannel(i, { members })} />
            ) : (
              <p className="text-xs text-[var(--muted)]">Not created. Tick to add this channel.</p>
            )}
          </div>
        ))}
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm text-[var(--red)]">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={() => setConfirm(true)} disabled={!(plan.manual ? plan.teamName.trim() : /^P-/.test(plan.teamName.trim())) || (!channelsOn.length && channelOnly)}>
          {channelOnly ? "Add channel" : "Create team"}
        </Button>
      </div>

      <Modal
        open={confirm && shown}
        onClose={() => !busy && setConfirm(false)}
        title={channelOnly ? "Add this channel?" : "Create this team?"}
        subtitle="SyncHub does this in Teams through your signed-in browsers. It can't be undone from here."
        footer={
          <>
            <Button onClick={() => setConfirm(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={create} disabled={busy}>
              {busy ? "Queuing…" : channelOnly ? "Add channel" : "Create team"}
            </Button>
          </>
        }
      >
        <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm">
          <li className="flex justify-between gap-4 px-3 py-2">
            <span className="text-[var(--muted)]">Team</span>
            <span className="text-right [overflow-wrap:anywhere]">{plan.teamName}</span>
          </li>
          {!channelOnly && (
            <li className="flex justify-between gap-4 px-3 py-2">
              <span className="text-[var(--muted)]">Team members</span>
              <span>{kept(plan.teamMembers).length}</span>
            </li>
          )}
          {channelsOn.map((c) => (
            <li key={c.key} className="flex justify-between gap-4 px-3 py-2">
              <span className="text-[var(--muted)] [overflow-wrap:anywhere]">{c.name}</span>
              <span className="shrink-0 text-right">
                {kept(c.members).length} people
                {c.tracker && !c.noTracker ? " + tracker" : ""}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-[var(--muted)]">
          {channelOnly
            ? `Runs in your main Chrome profile (${MAIN_ACCOUNT}); keep Chrome open.`
            : `Part 1 runs in the Chrome profile signed in to Teams as ${CREATOR_ACCOUNT}; part 2 in your main profile. Both need SyncHub and Teams open in Chrome.`}
        </p>
      </Modal>
    </section>
  );
}

// How a "Create team" request is going, shown under the project.
export function TeamJobLine({ job }: { job: TeamJobView }) {
  const r = job.result;
  const tone =
    job.status === "done" ? "var(--green)" : job.status === "failed" ? "var(--red)" : "var(--accent)";
  const label =
    job.status === "done"
      ? "Done in Teams"
      : job.status === "failed"
        ? "Team creation stopped"
        : job.status === "create" || job.status === "channels"
          ? "Waiting for SyncHub"
          : "Creating team…";
  const missing = [...(r?.notFound || []), ...(r?.ambiguous || []), ...(r?.failed || [])];
  return (
    <div className="mt-1 max-w-[240px] text-[11px] leading-snug" onClick={(e) => e.stopPropagation()}>
      <div style={{ color: tone }}>{label}</div>
      {job.step && job.status !== "done" && <div className="text-[var(--faint)] [overflow-wrap:anywhere]">{job.step}</div>}
      {missing.length > 0 && (
        <div className="text-[var(--amber)]" title={missing.join("\n")}>
          {missing.length} {missing.length === 1 ? "thing" : "things"} to check by hand. Open the project to see what.
        </div>
      )}
    </div>
  );
}

// The team exists but part 2 stopped: run the channels, members and
// trackers again (channels already there are reused, people already in are skipped).
function RetryChannels({ id }: { id: string }) {
  const [state, setState] = useState<"" | "busy" | "asked" | string>("");
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Button
        disabled={state === "busy" || state === "asked"}
        onClick={async () => {
          setState("busy");
          const res = await authFetch("/api/teams-create", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ retry: id }) });
          const d = res ? await res.json().catch(() => ({})) : {};
          setState(res && res.ok ? "asked" : d.error || "Could not retry");
        }}
      >
        {state === "asked" ? "Asked SyncHub to try again" : "Try the channels again"}
      </Button>
      <span className="text-xs text-[var(--muted)]">
        {state && state !== "busy" && state !== "asked" ? state : "The team stays as it is; SyncHub in your main profile finishes the channels, members and Time Tracker."}
      </span>
    </div>
  );
}

// The full report of a request: every person not added, and why.
export function TeamJobReport({ job }: { job: TeamJobView & { log?: string[] } }) {
  const r = job.result;
  const rows: [string, string[] | undefined, string][] = [
    ["Not found in Teams", r?.notFound, "var(--red)"],
    ["More than one match (not guessed)", r?.ambiguous, "var(--amber)"],
    ["Could not be added", r?.failed, "var(--red)"],
  ];
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-sm" onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold [overflow-wrap:anywhere]">{job.teamName}</h3>
        <TeamJobLine job={job} />
      </div>
      {r?.error && <p className="mt-2 text-[var(--red)]">{r.error}</p>}
      <div className="mt-2 grid gap-2 md:grid-cols-3">
        {rows.map(([title, list, color]) => (
          <div key={title} className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5">
            <div className="text-xs text-[var(--muted)]">{title}</div>
            <div className="mt-1 text-xs" style={{ color: list?.length ? color : "var(--faint)" }}>
              {list?.length ? list.join("; ") : "None"}
            </div>
          </div>
        ))}
      </div>
      {r && r.added.length > 0 && (
        <p className="mt-2 text-xs text-[var(--muted)]">Added: {r.added.length} people</p>
      )}
      {((job.status === "failed" && (job.log || []).some((l) => /Team created|Trying the channels again/.test(l))) ||
        (job.status === "done" && (r?.failed?.length ?? 0) > 0)) && <RetryChannels id={job.id} />}
      {job.log && job.log.length > 0 && <JobSteps job={job} />}
    </div>
  );
}

// The request's steps. While SyncHub is working on it, the list opens by itself,
// shows what is happening now, and follows the newest step (the page refreshes
// every few seconds). It can still be closed by hand.
function JobSteps({ job }: { job: TeamJobView & { log?: string[] } }) {
  const running = !["done", "failed"].includes(job.status);
  const [open, setOpen] = useState(running);
  const wasRunning = useRef(running);
  const listRef = useRef<HTMLUListElement>(null);
  const log = job.log || [];

  // Opens again when a new run starts (e.g. after "Try the channels again").
  useEffect(() => {
    if (running && !wasRunning.current) setOpen(true);
    wasRunning.current = running;
  }, [running]);

  // Keep the newest step in view.
  useEffect(() => {
    if (open && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [open, log.length]);

  return (
    <details
      className="mt-2 text-xs text-[var(--muted)]"
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="cursor-pointer select-none">
        Steps{running ? " · running now" : ` · ${log.length}`}
      </summary>
      {running && job.step && (
        <div className="mt-1.5 flex items-start gap-2 text-[var(--text)]">
          <span className="mt-1 h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--accent)]" aria-hidden />
          <span className="[overflow-wrap:anywhere]">Now: {job.step}</span>
        </div>
      )}
      <ul ref={listRef} className="mt-1 max-h-64 space-y-0.5 overflow-y-auto pr-1 font-mono text-[11px]">
        {log.map((l, i) => (
          <li key={i} className={i === log.length - 1 && running ? "text-[var(--text)]" : undefined}>
            {l}
          </li>
        ))}
      </ul>
    </details>
  );
}

// "Create team" / "Add channel" by hand: the name first, then the usual
// review panel (people ticked, owners and members) before SyncHub makes it.
export function ManualStart({
  ask,
  teams,
  onClose,
  onStart,
}: {
  ask: { kind: "team" | "channel"; p?: ProjectLike & { teamName?: string } };
  teams: string[]; // active teams in Teams (from SyncHub's Teams list)
  onClose: () => void;
  onStart: (plan: PanelPlan) => void;
}) {
  const [team, setTeam] = useState(ask.p?.teamName || "");
  const [channel, setChannel] = useState("");
  const [type, setType] = useState<"managers" | "modeling">("modeling");
  const [teamQ, setTeamQ] = useState("");
  // Every word typed must be in the team's name: project number, client or
  // project name, in any order ("needham 803", "gensler second").
  const words = teamQ.toLowerCase().split(/[\s,]+/).filter(Boolean);
  const teamList = teams.filter((t) => words.every((w) => t.toLowerCase().includes(w))).slice(0, 50);
  const isTeam = ask.kind === "team";
  const ready = isTeam ? team.trim().length > 2 : team.trim().length > 2 && channel.trim().length > 0;
  const go = () => {
    if (!ready) return;
    const plan = isTeam
      ? manualTeamPlan(team)
      : manualChannelPlan({ teamName: team.trim(), channelName: channel, type, no: ask.p?.no, team: ask.p?.team });
    onStart({ ...(plan as PanelPlan), manual: true });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={isTeam ? "Create a team" : "Add a channel"}
      subtitle={
        isTeam
          ? "For a project not in Tijori yet. Start the name with P-number (e.g. P-812-Client- Project) so it links to the project once Tijori has it."
          : ask.p
            ? `A private channel in ${ask.p.teamName}.`
            : "A private channel in one of your active teams. It shows under that team's project."
      }
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={go} disabled={!ready}>
            Next: choose the people
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {isTeam && (
          <label className="block text-xs text-[var(--muted)]">
            Team name
            <input autoFocus value={team} onChange={(e) => setTeam(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} placeholder="P-812-Client- Project name" className={`${field} mt-1`} />
          </label>
        )}
        {!isTeam && !ask.p && (
          <div className="text-xs text-[var(--muted)]">
            Team
            {teams.length ? (
              <>
                {team ? (
                  <div className="mt-1 flex items-center gap-2 rounded-md border border-[var(--accent)]/50 bg-[var(--accent)]/10 px-2.5 py-1.5 text-sm text-[var(--text)]">
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{team}</span>
                    <button type="button" onClick={() => setTeam("")} className="shrink-0 text-xs text-[var(--muted)] hover:text-[var(--text)]">
                      Change
                    </button>
                  </div>
                ) : (
                  <>
                    <input
                      autoFocus
                      value={teamQ}
                      onChange={(e) => setTeamQ(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && teamList.length === 1 && setTeam(teamList[0])}
                      placeholder="Project number, client or project name"
                      role="combobox"
                      aria-expanded={words.length > 0}
                      aria-controls="team-results"
                      className={`${field} mt-1`}
                    />
                    {words.length > 0 && (
                      <ul id="team-results" role="listbox" className="mt-1 max-h-56 overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--bg)] text-sm">
                        {teamList.length ? (
                          teamList.map((t) => (
                            <li key={t}>
                              <button type="button" role="option" aria-selected={false} onClick={() => setTeam(t)} className="w-full px-2.5 py-1.5 text-left text-[var(--text)] hover:bg-[var(--surface-2)]">
                                {t}
                              </button>
                            </li>
                          ))
                        ) : (
                          <li className="px-2.5 py-2 text-xs text-[var(--faint)]">No active team matches.</li>
                        )}
                      </ul>
                    )}
                    <span className="mt-1 block text-[11px] text-[var(--faint)]">{teams.length} active teams. Type to find one.</span>
                  </>
                )}
              </>
            ) : (
              <>
                <input autoFocus value={team} onChange={(e) => setTeam(e.target.value)} placeholder="Exact team name in Teams" className={`${field} mt-1`} />
                <span className="mt-1 block text-[11px] text-[var(--faint)]">The Teams list has not been read yet: type the name exactly as it is in Teams.</span>
              </>
            )}
          </div>
        )}
        {!isTeam && (
          <>
            <label className="block text-xs text-[var(--muted)]">
              Channel name
              <input autoFocus={!!ask.p} value={channel} onChange={(e) => setChannel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} placeholder="e.g. 812-2 - Level 3" className={`${field} mt-1`} />
            </label>
            <fieldset className="text-xs text-[var(--muted)]">
              <legend>Who goes in it</legend>
              <label className="mt-1.5 flex items-start gap-2 text-sm text-[var(--text)]">
                <input type="radio" checked={type === "modeling"} onChange={() => setType("modeling")} className="mt-1 accent-[var(--accent)]" />
                <span>
                  Modeling and QC list
                  <span className="block text-xs text-[var(--muted)]">The modeling team, plus the project&apos;s Arch, MEP and QC as owners. Never the US team.</span>
                </span>
              </label>
              <label className="mt-1.5 flex items-start gap-2 text-sm text-[var(--text)]">
                <input type="radio" checked={type === "managers"} onChange={() => setType("managers")} className="mt-1 accent-[var(--accent)]" />
                <span>
                  Managers list
                  <span className="block text-xs text-[var(--muted)]">The managers, plus the project&apos;s PM, Arch and MEP managers.</span>
                </span>
              </label>
            </fieldset>
          </>
        )}
        {isTeam && <p className="text-xs text-[var(--muted)]">Next you review the team members and its Managers, Modeling and QC and Field Team channels, as for every new team.</p>}
      </div>
    </Modal>
  );
}
