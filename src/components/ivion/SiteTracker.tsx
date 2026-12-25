"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Hand, MessageSquare, Trash2 } from "lucide-react";
import { Chip, ChipRow, SearchBox, inputClass } from "@/components/ui/Controls";
import { authFetch } from "@/lib/auth-fetch";
import { subscribeUpdates } from "@/lib/use-snapshot";
import type { IvionView, ViewSite } from "@/lib/ivion-view";
import {
  STAGE_AT,
  TRACK_STAGES,
  autoStage,
  fingerprint,
  newestSeen,
  type TrackEntry,
  type TrackStage,
  type TrackerStore,
} from "@/lib/ivion-tracker-types";

// IVION page, Now tab: one slender row per site, from upload to deleted.
// SyncHub's reads move each site along; a stage, the bundle names and notes
// can be set by hand (a stage set by hand holds until new data comes in).

type Row = {
  key: string; // site name
  no: string; // project (or sub-project) number
  main: string; // main project number
  project: string; // project name
  site: ViewSite | null; // null: deleted from IVION
  goneAt?: string;
  goneBundles?: string[];
};
type Resolved = {
  stage: TrackStage;
  auto: { stage: TrackStage; why: string };
  byHand: TrackEntry["stage"] | null;
  handStale: boolean; // set by hand, then new data came in
  isNew: boolean;
  last: { name: string; by?: string; at?: string } | null;
  current: { name: string; live: boolean | null; by?: string; at?: string } | null;
  notes: number;
};
type Show = "active" | TrackStage | "new" | "notes";
type Sort = "work" | "no-desc" | "no-asc" | "recent";

const mainOf = (no: string) => no.split(/[-.]/)[0];
const when = (iso?: string) => {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) : "";
};

function resolve(r: Row, e: TrackEntry | undefined): Resolved {
  const s = r.site;
  const auto = s ? autoStage(s) : { stage: "deleted" as TrackStage, why: `Deleted from IVION${r.goneAt ? ` on ${when(r.goneAt)}` : ""}` };
  const fp = s ? fingerprint(s) : "gone";
  const hand = e?.stage || null;
  const handOk = !!hand && hand.fp === fp;
  const names = s ? (s.bundles || []).map((b) => b.name) : r.goneBundles || [];
  // Last saved bundle: the newest SyncHub saw, unless one was typed in since.
  const seen = newestSeen(e, names);
  const lastHand = e?.last && (!seen?.at || Date.parse(e.last.at) >= Date.parse(seen.at)) ? e.last : null;
  const last = lastHand ? { name: lastHand.name, by: lastHand.by, at: lastHand.at } : seen ? { name: seen.name, at: seen.at || undefined } : null;
  // In dataset management: a loaded bundle first, else any bundle on the site.
  const live = s?.bundles?.find((b) => b.loaded) || s?.bundles?.[0];
  const curHand = e?.current && (!seen?.at || Date.parse(e.current.at) >= Date.parse(seen.at)) ? e.current : null;
  const current = curHand ? { name: curHand.name, live: null, by: curHand.by, at: curHand.at } : live ? { name: live.name, live: live.loaded } : null;
  return {
    stage: handOk ? hand!.key : auto.stage,
    auto,
    byHand: handOk ? hand : null,
    handStale: !!hand && !handOk,
    isNew: !!s?.datasets.some((d) => d.isNew),
    last,
    current,
    notes: e?.notes?.length || 0,
  };
}

export default function SiteTracker({ data, renderSite, q, setQ, onLink }: { data: IvionView; renderSite: (s: ViewSite) => React.ReactNode; q: string; setQ: (v: string) => void; onLink: (s: ViewSite) => void }) {
  const [store, setStore] = useState<TrackerStore>({ sites: {} });
  const [loadError, setLoadError] = useState("");
  const [show, setShow] = useState<Show>("active");
  const [sort, setSort] = useState<Sort>("work");
  const [open, setOpen] = useState<string | null>(null);
  const [groupsOpen, setGroupsOpen] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    const res = await authFetch("/api/ivion/tracker").catch(() => null);
    if (!res?.ok) return setLoadError("Could not load what was set by hand.");
    setLoadError("");
    setStore((await res.json()) as TrackerStore);
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    const off = subscribeUpdates((names) => names.includes("ivion-tracker") && void load());
    return () => {
      clearTimeout(t);
      off?.();
    };
  }, [load]);

  // Every linked site (main and sub-projects), and sites deleted from IVION.
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const p of data.projects) {
      for (const s of p.sites) out.push({ key: s.name, no: s.no || p.no, main: p.no, project: p.name, site: s });
      for (const sp of p.subs) for (const s of sp.sites) out.push({ key: s.name, no: s.no || sp.no, main: p.no, project: p.name, site: s });
    }
    const names = new Map(data.projects.map((p) => [p.no, p.name]));
    for (const g of data.gone || []) {
      if (!g.no || out.some((r) => r.key === g.name)) continue;
      out.push({ key: g.name, no: g.no, main: mainOf(g.no), project: names.get(mainOf(g.no)) || "", site: null, goneAt: g.goneAt, goneBundles: g.bundles });
    }
    return out;
  }, [data]);

  const resolved = useMemo(() => new Map(rows.map((r) => [r.key, resolve(r, store.sites[r.key])])), [rows, store]);
  const R = (r: Row) => resolved.get(r.key)!;

  const fits = useCallback(
    (r: Row, s: Show) => {
      const x = resolved.get(r.key)!;
      if (s === "active") return x.stage !== "deleted";
      if (s === "new") return x.isNew;
      if (s === "notes") return x.notes > 0;
      return x.stage === s;
    },
    [resolved]
  );
  const visible = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (!fits(r, show)) return false;
      if (!t) return true;
      const x = resolved.get(r.key)!;
      return [r.no, `p${r.no}`, r.project, r.key, x.last?.name || "", x.current?.name || ""].some((v) => v.toLowerCase().includes(t));
    });
    // Groups by main project, in the chosen order.
    const groups = new Map<string, Row[]>();
    for (const r of list) (groups.get(r.main) || groups.set(r.main, []).get(r.main)!).push(r);
    const latest = new Map(data.projects.map((p) => [p.no, p.latest]));
    const work = (rs: Row[]) => Math.min(...rs.map((r) => (resolved.get(r.key)!.isNew ? -1 : STAGE_AT[resolved.get(r.key)!.stage])));
    const num = (n: string) => parseInt(n, 10) || 0;
    return [...groups.entries()]
      .map(([main, rs]) => ({ main, rows: rs.sort((a, b) => a.no.localeCompare(b.no, undefined, { numeric: true }) || a.key.localeCompare(b.key)) }))
      .sort((a, b) =>
        sort === "no-desc"
          ? num(b.main) - num(a.main)
          : sort === "no-asc"
            ? num(a.main) - num(b.main)
            : sort === "recent"
              ? (latest.get(b.main) || 0) - (latest.get(a.main) || 0)
              : work(a.rows) - work(b.rows) || (latest.get(b.main) || 0) - (latest.get(a.main) || 0)
      );
  }, [rows, show, q, sort, fits, resolved, data.projects]);

  const count = (s: Show) => rows.filter((r) => fits(r, s)).length;

  const post = useCallback(
    async (body: Record<string, unknown>) => {
      const res = await authFetch("/api/ivion/tracker", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
      const b = res ? await res.json().catch(() => null) : null;
      if (!res?.ok || !b?.entry) return false;
      setStore((s) => ({ ...s, sites: { ...s.sites, [String(body.site)]: b.entry as TrackEntry } }));
      return true;
    },
    []
  );

  return (
    <section className="mb-6">
      <div className="mb-2.5">
        <h2 className="text-sm font-semibold">Site tracker</h2>
        <p className="text-xs text-[var(--faint)]">Every IVION site, from upload to deleted. SyncHub moves it along; set a stage, the bundles or a note by hand from a site&apos;s row.</p>
      </div>
      <div className="mb-3 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox value={q} onChange={setQ} placeholder="Project, site or bundle" className="w-full sm:w-72" />
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={`${inputClass} sm:w-60`} aria-label="Order">
            <option value="work">Needs work first</option>
            <option value="recent">Newest activity</option>
            <option value="no-desc">Project number, high to low</option>
            <option value="no-asc">Project number, low to high</option>
          </select>
        </div>
        <ChipRow>
          <Chip active={show === "active"} onClick={() => setShow("active")} count={count("active")}>
            All but deleted
          </Chip>
          {TRACK_STAGES.map((s) => (
            <Chip key={s.key} active={show === s.key} onClick={() => setShow(s.key)} count={count(s.key)} tone={s.key === "deleted" ? "red" : "accent"}>
              {s.label}
            </Chip>
          ))}
          <Chip active={show === "new"} onClick={() => setShow("new")} count={count("new")}>
            New data
          </Chip>
          <Chip active={show === "notes"} onClick={() => setShow("notes")} count={count("notes")}>
            With notes
          </Chip>
        </ChipRow>
      </div>
      {loadError && <p className="mb-2 text-xs text-[var(--amber)]">{loadError}</p>}

      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <div className="hidden h-8 items-center gap-4 border-b border-[var(--border)] px-3.5 text-[11px] text-[var(--faint)] md:grid md:grid-cols-[minmax(0,2.3fr)_minmax(0,3fr)_minmax(0,1.6fr)_3rem]">
          <span>Project · site</span>
          <span className="grid grid-cols-7 gap-[2px]">
            {TRACK_STAGES.map((s) => (
              <span key={s.key} className="truncate text-center" title={s.label}>
                {s.short}
              </span>
            ))}
          </span>
          <span>Bundles</span>
          <span />
        </div>

        {!visible.length && <p className="px-4 py-6 text-sm text-[var(--muted)]">No site matches.</p>}
        {visible.map((g) => {
          const multi = g.rows.length > 1;
          const gOpen = !multi || (groupsOpen[g.main] ?? (g.rows.length <= 3 || !!q.trim() || show !== "active"));
          const head = g.rows[0];
          return (
            <Fragment key={g.main}>
              {multi && (
                <button
                  type="button"
                  onClick={() => setGroupsOpen((o) => ({ ...o, [g.main]: !gOpen }))}
                  aria-expanded={gOpen}
                  className="flex h-8 w-full items-center gap-2 border-b border-[var(--border)] bg-white/[0.012] px-3.5 text-left text-[12.5px] hover:bg-white/[0.025]"
                >
                  {gOpen ? <ChevronDown size={14} className="text-[var(--faint)]" /> : <ChevronRight size={14} className="text-[var(--faint)]" />}
                  <span className="num min-w-11 shrink-0 whitespace-nowrap font-semibold text-[var(--accent)]">P{g.main}</span>
                  <span className="truncate font-semibold">{head.project}</span>
                  <span className="shrink-0 text-[11.5px] text-[var(--faint)]">
                    {g.rows.length} sites
                    {g.rows.some((r) => R(r).isNew) ? " · new data" : ""}
                  </span>
                  {!gOpen && <MiniStages rows={g.rows.map(R)} />}
                </button>
              )}
              {gOpen &&
                g.rows.map((r) => (
                  <SiteRow
                    key={r.key}
                    r={r}
                    x={R(r)}
                    entry={store.sites[r.key]}
                    sub={multi}
                    open={open === r.key}
                    onToggle={() => setOpen((o) => (o === r.key ? null : r.key))}
                    post={post}
                    renderSite={renderSite}
                    onLink={onLink}
                  />
                ))}
            </Fragment>
          );
        })}

        <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[var(--border)] px-3.5 py-2 text-[11px] text-[var(--faint)]">
          <Legend c="color-mix(in srgb, var(--green) 70%, var(--surface-2))">Done</Legend>
          <Legend c="var(--accent)">Where the site is</Legend>
          <Legend c="var(--surface-2)">Not yet</Legend>
          <Legend c="var(--red)">Deleted</Legend>
          <span className="inline-flex items-center gap-1 text-[var(--amber)]">
            <Hand size={11} /> Set by hand
          </span>
        </div>
      </div>
    </section>
  );
}

function Legend({ c, children }: { c: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2 w-3.5 rounded-[2px]" style={{ backgroundColor: c }} />
      {children}
    </span>
  );
}

// The seven stages as a slim strip.
function Steps({ stage, className = "" }: { stage: TrackStage; className?: string }) {
  const at = STAGE_AT[stage];
  return (
    <div className={`grid h-3.5 grid-cols-7 gap-[2px] ${className}`} aria-label={`Stage: ${TRACK_STAGES[at].label}`}>
      {TRACK_STAGES.map((s, i) => (
        <span
          key={s.key}
          title={s.label}
          className={`${i === 0 ? "rounded-l-[4px] rounded-r-[2px]" : i === 6 ? "rounded-l-[2px] rounded-r-[4px]" : "rounded-[2px]"}`}
          style={
            stage === "deleted" && i === 6
              ? { backgroundColor: "var(--red)" }
              : i < at
                ? { backgroundColor: "color-mix(in srgb, var(--green) 70%, var(--surface-2))" }
                : i === at
                  ? { backgroundColor: "var(--accent)", boxShadow: "0 0 0 1px var(--accent), 0 0 10px color-mix(in srgb, var(--accent) 35%, transparent)" }
                  : { backgroundColor: "var(--surface-2)" }
          }
        />
      ))}
    </div>
  );
}

// A collapsed project: how many of its sites are at each stage.
function MiniStages({ rows }: { rows: Resolved[] }) {
  const n = TRACK_STAGES.map((s) => rows.filter((r) => r.stage === s.key).length);
  return (
    <span className="ml-auto hidden items-center gap-2 text-[11px] text-[var(--faint)] md:flex">
      {TRACK_STAGES.map((s, i) => (n[i] ? <span key={s.key}>{`${n[i]} ${s.short}`}</span> : null))}
    </span>
  );
}

function SiteRow({
  r,
  x,
  entry,
  sub,
  open,
  onToggle,
  post,
  renderSite,
  onLink,
}: {
  r: Row;
  x: Resolved;
  entry: TrackEntry | undefined;
  sub: boolean;
  open: boolean;
  onToggle: () => void;
  post: (b: Record<string, unknown>) => Promise<boolean>;
  renderSite: (s: ViewSite) => React.ReactNode;
  onLink: (s: ViewSite) => void;
}) {
  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={`grid w-full grid-cols-[minmax(0,1fr)_34%] items-center gap-x-3 gap-y-0.5 border-b border-[var(--border)] px-3.5 py-2 text-left hover:bg-white/[0.02] md:h-10 md:grid-cols-[minmax(0,2.3fr)_minmax(0,3fr)_minmax(0,1.6fr)_3rem] md:gap-4 md:py-0 ${open ? "bg-white/[0.025]" : ""}`}
      >
        <span className={`flex min-w-0 items-baseline gap-2 ${sub ? "md:pl-6" : ""}`}>
          <span className={`num shrink-0 whitespace-nowrap text-[12.5px] font-semibold ${sub ? "text-[var(--muted)]" : "min-w-11 text-[var(--accent)]"}`}>P{r.no}</span>
          {!sub && <span className="hidden truncate text-[13px] font-medium sm:inline">{r.project}</span>}
          {x.isNew && <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-px text-[10.5px] text-[var(--accent)]">New data</span>}
          {x.byHand && <Hand size={11} className="shrink-0 self-center text-[var(--amber)]" aria-label="Stage set by hand" />}
          <span className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--faint)]" title={r.key}>
            {r.key}
          </span>
        </span>
        <Steps stage={x.stage} />
        <span className="hidden min-w-0 text-[11.5px] leading-tight md:block">
          {x.last || x.current ? (
            <>
              <span className="block truncate" title={x.last?.name}>
                <span className="text-[var(--faint)]">Last </span>
                {x.last?.name || "—"}
              </span>
              <span className="block truncate" title={x.current?.name}>
                <span className="text-[var(--faint)]">In DM </span>
                {x.current ? (
                  <span style={{ color: x.current.live === true ? "var(--green)" : x.current.live === false ? "var(--amber)" : undefined }}>
                    {x.current.name}
                    {x.current.live === true ? " · live" : x.current.live === false ? " · unloaded" : ""}
                  </span>
                ) : (
                  "—"
                )}
              </span>
            </>
          ) : (
            <span className="text-[var(--faint)]">{r.site && r.site.bundles === null ? "Bundles not read yet" : "No bundle yet"}</span>
          )}
        </span>
        <span className="hidden items-center justify-end gap-1.5 text-[11px] text-[var(--faint)] md:flex">
          {x.notes > 0 && (
            <span className="inline-flex items-center gap-0.5" title={`${x.notes} notes`}>
              <MessageSquare size={12} /> {x.notes}
            </span>
          )}
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
      </button>
      {open && <Editor r={r} x={x} entry={entry} post={post} renderSite={renderSite} onLink={onLink} />}
    </>
  );
}

function Editor({
  r,
  x,
  entry,
  post,
  renderSite,
  onLink,
}: {
  r: Row;
  x: Resolved;
  entry: TrackEntry | undefined;
  post: (b: Record<string, unknown>) => Promise<boolean>;
  renderSite: (s: ViewSite) => React.ReactNode;
  onLink: (s: ViewSite) => void;
}) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [details, setDetails] = useState(false);
  const fp = r.site ? fingerprint(r.site) : "gone";
  const run = async (what: string, body: Record<string, unknown>) => {
    setBusy(what);
    setErr("");
    const ok = await post({ site: r.key, ...body });
    setBusy("");
    if (!ok) setErr("Could not save. Try again.");
    return ok;
  };
  const notes = entry?.notes || [];
  const pick = "rounded-md border px-2.5 py-1 text-xs transition-colors disabled:opacity-50";

  return (
    <div className="grid gap-6 border-b border-[var(--border)] bg-[var(--bg)] px-3.5 py-4 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:pl-16">
      <div className="min-w-0">
        <h4 className="mb-2 text-[11.5px] font-medium text-[var(--muted)]">Stage</h4>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            disabled={!!busy}
            onClick={() => run("stage", { action: "stage", stage: null, fp })}
            className={`${pick} ${!x.byHand ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]" : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"}`}
          >
            Automatic (SyncHub)
          </button>
          {TRACK_STAGES.map((s) => (
            <button
              key={s.key}
              type="button"
              disabled={!!busy}
              onClick={() => run("stage", { action: "stage", stage: s.key, fp })}
              className={`${pick} ${x.byHand?.key === s.key ? "border-[var(--amber)] bg-[var(--amber)]/10 text-[var(--text)]" : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"}`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11.5px] text-[var(--faint)]">
          SyncHub: {x.auto.why}.{" "}
          {x.byHand
            ? `Set to "${TRACK_STAGES[STAGE_AT[x.byHand.key]].label}" by ${x.byHand.by}, ${when(x.byHand.at)}; holds until new data comes in.`
            : x.handStale
              ? "New data came in after a stage was set by hand, so it is back to automatic."
              : "A stage set by hand holds until new data comes in."}
        </p>

        <div className="mt-4 grid grid-cols-[8.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-xs">
          <BundleField label="Last saved bundle" value={x.last} disabled={!!busy} onSave={(name) => run("last", { action: "bundle", which: "last", name })} />
          <BundleField label="In dataset mgmt" value={x.current} disabled={!!busy} onSave={(name) => run("current", { action: "bundle", which: "current", name })} />
        </div>

        {r.site && (
          <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className="text-[var(--muted)]">Project</span>
            <span>
              Linked to <span className="num font-medium">P{r.no}</span>
              {r.site.how && <span className="text-[var(--faint)]"> {HOW[r.site.how] || ""}</span>}
            </span>
            <button type="button" onClick={() => onLink(r.site!)} className="rounded-md border border-[var(--border)] px-2 py-[3px] text-[var(--accent)] hover:bg-[var(--surface-2)]">
              Change project
            </button>
          </p>
        )}

        <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs">
          <span className="text-[var(--faint)]">Open:</span>
          <Link href={`/ivion?tab=dm&project=${encodeURIComponent(r.no)}`} className="text-[var(--accent)] hover:underline">
            Dataset management
          </Link>
          <Link href={`/project/${encodeURIComponent(r.no)}`} className="text-[var(--accent)] hover:underline">
            Project page
          </Link>
          <Link href={`/data?project=${encodeURIComponent(r.no)}`} className="text-[var(--accent)] hover:underline">
            Data
          </Link>
          {r.site && (
            <button type="button" onClick={() => setDetails((d) => !d)} className="text-[var(--accent)] hover:underline">
              {details ? "Hide site details" : "Site details, handover ticks"}
            </button>
          )}
        </p>
        {err && <p className="mt-2 text-xs text-[var(--red)]">{err}</p>}
      </div>

      <div className="min-w-0">
        <h4 className="mb-2 text-[11.5px] font-medium text-[var(--muted)]">Notes{notes.length ? ` (${notes.length})` : ""}</h4>
        {notes.length > 0 && (
          <ul className="mb-3 max-h-64 space-y-2.5 overflow-y-auto pr-1">
            {notes.map((n) => (
              <li key={n.id} className="group text-[12.5px]">
                <p className="flex items-center gap-2 text-[11px] text-[var(--faint)]">
                  {n.by} · {when(n.at)}
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => confirm("Delete this note?") && run("unnote", { action: "unnote", id: n.id })}
                    className="opacity-0 transition-opacity hover:text-[var(--red)] focus-visible:opacity-100 group-hover:opacity-100"
                    aria-label="Delete note"
                  >
                    <Trash2 size={11} />
                  </button>
                </p>
                <p className="whitespace-pre-wrap break-words">{n.text}</p>
              </li>
            ))}
          </ul>
        )}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (note.trim() && (await run("note", { action: "note", text: note }))) setNote("");
          }}
          className="flex items-end gap-2"
        >
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) (e.currentTarget.form as HTMLFormElement | null)?.requestSubmit();
            }}
            rows={2}
            placeholder="Add a note…"
            className={`${inputClass} min-h-[2.5rem] flex-1 resize-y text-[12.5px]`}
          />
          <button type="submit" disabled={!note.trim() || !!busy} className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs text-[var(--accent)] disabled:opacity-40">
            {busy === "note" ? "Adding…" : "Add"}
          </button>
        </form>
      </div>

      {details && r.site && <div className="md:col-span-2">{renderSite(r.site)}</div>}
    </div>
  );
}

const HOW: Record<string, string> = { you: "by you", number: "by the number in its name", dataset: "by the numbers in its dataset names", code: "by its site code", name: "by its name" };

function BundleField({ label, value, disabled, onSave }: { label: string; value: { name: string; by?: string; at?: string } | null; disabled: boolean; onSave: (name: string | null) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState("");
  return (
    <>
      <span className="text-[var(--muted)]">{label}</span>
      {editing ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (await onSave(v.trim() || null)) setEditing(false);
          }}
          className="flex gap-1.5"
        >
          <input autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditing(false)} className={`${inputClass} h-8 flex-1 text-xs`} placeholder="Bundle name" />
          <button type="submit" disabled={disabled} className="rounded-md border border-[var(--border)] px-2.5 text-[var(--accent)]">
            Save
          </button>
          <button type="button" onClick={() => setEditing(false)} className="px-1.5 text-[var(--faint)]">
            Cancel
          </button>
        </form>
      ) : (
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1">
            {value?.name || <span className="text-[var(--faint)]">None yet</span>}
            {value && (
              <span className="text-[var(--faint)]">
                {" "}
                · {value.by ? `by ${value.by}` : "SyncHub"}
                {value.at ? `, ${when(value.at)}` : ""}
              </span>
            )}
          </span>
          <button
            type="button"
            onClick={() => {
              setV(value?.name || "");
              setEditing(true);
            }}
            className="shrink-0 text-[var(--accent)] hover:underline"
          >
            Edit
          </button>
        </span>
      )}
    </>
  );
}
