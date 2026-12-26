"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, FolderPlus, Pause, Play, RefreshCw } from "lucide-react";
import { Chip, ChipRow, SearchBox, inputClass } from "@/components/ui/Controls";
import { authFetch } from "@/lib/auth-fetch";
import { subscribeUpdates } from "@/lib/use-snapshot";
import { kickSyncHub } from "@/lib/synchub-tabs";
import { useDriveFolders } from "@/components/data/DriveFolders";
import { e57Access, e57Folder, e57Supported, pickE57Folder, readE57Folder } from "@/lib/e57-folder";
import { KINDS, type Ask, type BackupPlan, type FileState, type PlanProject } from "@/lib/acc-backup-types";

// Data → ACC backup: the point-cloud files on the project drives (RCS) and in
// the E57 folder, and where each goes on ACC. Anything not certain is asked
// once and remembered. Uploading is done by SyncHub in your Chrome (it reads
// ACC and uploads through ACC's own page); nothing on ACC is replaced or
// deleted, and the drives are only read.

type Show = "all" | "toUpload" | "uploading" | "upToDate" | "confirm" | "noClient" | "problem";
const GB = 1024 ** 3;
const size = (b: number) => (b >= GB ? `${(b / GB).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1024 ** 2))} MB`);
const when = (iso?: string | null) => {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) : "";
};
const STATE: Record<PlanProject["state"], { label: string; color: string }> = {
  toUpload: { label: "To upload", color: "var(--muted)" },
  uploading: { label: "Uploading", color: "var(--accent)" },
  upToDate: { label: "Up to date", color: "var(--green)" },
  confirm: { label: "Needs confirmation", color: "var(--amber)" },
  noClient: { label: "Client not on ACC yet", color: "var(--faint)" },
  accNotRead: { label: "ACC not read yet", color: "var(--faint)" },
  problem: { label: "Problem", color: "var(--red)" },
};
const FILE: Record<FileState, { label: string; color: string }> = {
  onAcc: { label: "Checked on ACC", color: "var(--green)" },
  uploading: { label: "Uploading", color: "var(--accent)" },
  toUpload: { label: "To upload", color: "var(--faint)" },
  failed: { label: "Upload failed", color: "var(--red)" },
  waiting: { label: "Waiting for your answer", color: "var(--amber)" },
};

export default function AccBackup() {
  const [plan, setPlan] = useState<BackupPlan | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [e57, setE57] = useState<{ name: string; access: string } | null>(null);
  const [busy, setBusy] = useState("");
  const { folders } = useDriveFolders();
  const [asked, setAsked] = useState(false);
  const [say, setSay] = useState(""); // what SyncHub answered to the last button
  // After a button: SyncHub in this browser starts at once; the request also
  // went to the other computers (the office PC) through the dashboard.
  const canRead = folders.some((f) => f.access === "granted");
  const kick = useCallback(
    async (what: "acc" | "accUpload") => {
      const r = await kickSyncHub(what);
      if (r && !r.ok) return setSay(r.reason || "SyncHub did not start.");
      if (what === "acc") return setSay(r ? "SyncHub is reading ACC in its own window." : "Asked SyncHub on the office PC to read ACC.");
      setSay(r && canRead ? "SyncHub has started: leave its ACC window open." : "Asked SyncHub on the office PC (the one that can read T:) to start.");
    },
    [canRead]
  );
  // "Read ACC now": SyncHub reads the ACC projects and the backup's folders.
  const readAcc = useCallback(async () => {
    setAsked(true);
    const res = await authFetch("/api/synchub/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ what: "acc" }) }).catch(() => null);
    if (!res?.ok) {
      setAsked(false);
      return setErr("Could not ask SyncHub to read ACC.");
    }
    await kick("acc");
  }, [kick]);

  const load = useCallback(async () => {
    const res = await authFetch("/api/acc-backup").catch(() => null);
    if (!res?.ok) return setErr("Could not load the backup plan.");
    setErr("");
    const p = (await res.json()) as BackupPlan;
    setPlan((prev) => {
      if (prev && p.accReadAt !== prev.accReadAt) setAsked(false);
      return p;
    });
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    const off = subscribeUpdates((n) => n.includes("acc-backup") && void load());
    return () => {
      clearTimeout(t);
      off?.();
    };
  }, [load]);

  // While something uploads: its step and progress every 2 minutes (a small
  // question, not the whole plan; the result itself is announced).
  const uploadingNow = !!plan?.totals.uploading;
  useEffect(() => {
    if (!uploadingNow) return;
    const t = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const r = await authFetch("/api/acc-backup?part=now").catch(() => null);
      const now = r?.ok ? ((await r.json()) as { now: { key: string; no: string; note?: string; at: string }[] }).now : undefined;
      if (now === undefined) return;
      if (!now.length) return void load();
      const by = new Map(now.map((x) => [x.key, x]));
      setPlan((p) =>
        p && {
          ...p,
          projects: p.projects.map((x) => (x.no === now[0].no ? { ...x, groups: x.groups.map((g) => ({ ...g, files: g.files.map((f) => (by.has(f.key) ? { ...f, note: by.get(f.key)!.note, at: by.get(f.key)!.at } : f)) })) } : x)),
          totals: { ...p.totals, uploading: p.totals.uploading && { ...p.totals.uploading, note: now.length > 1 ? undefined : now[0].note, at: now[0].at } },
        }
      );
    }, 120000);
    return () => clearInterval(t);
  }, [uploadingNow, load]);

  // The E57 folder: read it when the page opens (if Chrome already allows it).
  const readE57 = useCallback(
    async (ask: boolean) => {
      const h = await e57Folder();
      if (!h) return setE57(null);
      const access = await e57Access(h, ask);
      setE57({ name: h.name, access });
      if (access !== "granted") return;
      setBusy("e57");
      try {
        const changed = await readE57Folder(h);
        if (changed) await load();
        else setPlan((p) => p && { ...p, e57ReadAt: new Date().toISOString() });
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Could not read the E57 folder");
      } finally {
        setBusy("");
      }
    },
    [load]
  );
  useEffect(() => {
    const t = setTimeout(() => void readE57(false), 0);
    return () => clearTimeout(t);
  }, [readE57]);

  const post = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(JSON.stringify(body).slice(0, 60));
      const res = await authFetch("/api/acc-backup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
      setBusy("");
      if (!res?.ok) {
        const b = res ? await res.json().catch(() => null) : null;
        setErr(b?.error || "Could not save. Try again.");
        return;
      }
      if (body.action === "readAcc") await kick("acc");
      else if (body.action === "test" || (body.action === "run" && body.on)) await kick("accUpload");
      else if (body.action === "run" && body.now) {
        void kickSyncHub("accStop");
        setSay("Stopping: the files that were uploading go back to \"To upload\".");
      } else setSay("");
      await load();
    },
    [load, kick]
  );

  const list = useMemo(() => {
    if (!plan) return [];
    const t = q.trim().toLowerCase();
    return plan.projects.filter((p) => {
      if (t && ![p.no, `p${p.no}`, p.name, p.client, p.accProject || "", ...p.groups.flatMap((g) => g.files.map((f) => f.n))].some((v) => v.toLowerCase().includes(t))) return false;
      if (show === "all") return true;
      if (show === "noClient") return p.state === "noClient";
      return p.state === show;
    });
  }, [plan, q, show]);
  const count = (s: Show) => (plan ? plan.projects.filter((p) => (s === "all" ? true : p.state === s)).length : 0);

  if (!plan) return <p className="text-sm text-[var(--muted)]">{err || "Loading the backup plan…"}</p>;
  const T = plan.totals;

  return (
    <div>
      {/* Sources, totals, start */}
      <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))_auto]">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 text-xs">
          <p className="text-[12px] text-[var(--muted)]">Sources (read only)</p>
          {/* Drive folders: as read on whichever computer has them (the office PC); "this browser" when it can read them too. */}
          {[...new Set([...plan.drives.map((d) => d.label), ...folders.map((f) => f.label)])].map((label) => {
            const d = plan.drives.find((x) => x.label === label);
            const here = folders.find((f) => f.label === label);
            return (
              <p key={label} className="mt-1.5 flex flex-wrap items-center gap-x-2">
                <span className="h-[7px] w-[7px] rounded-full" style={{ backgroundColor: d ? "var(--green)" : "var(--amber)" }} />
                {label}
                <span className="text-[var(--faint)]">
                  · project drives{d ? `, read ${when(d.at)} · ${d.projects} projects` : ", not read yet"}
                  {here ? " · this browser can read it" : " · read on the computer that has it"}
                </span>
              </p>
            );
          })}
          {!plan.drives.length && !folders.length && <p className="mt-1.5 text-[var(--faint)]">No project drive read yet: add T: on the SyncHub page, on the office PC.</p>}
          {e57 ? (
            <p className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="h-[7px] w-[7px] rounded-full" style={{ backgroundColor: e57.access === "granted" ? "var(--green)" : "var(--amber)" }} />
              {e57.name} <span className="text-[var(--faint)]">· E57{plan.e57ReadAt ? `, read ${when(plan.e57ReadAt)}` : ""}</span>
              {e57.access === "granted" ? (
                <button type="button" disabled={!!busy} onClick={() => readE57(false)} className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline">
                  <RefreshCw size={11} className={busy === "e57" ? "animate-spin" : ""} /> Read now
                </button>
              ) : (
                <button type="button" onClick={() => readE57(true)} className="text-[var(--accent)] hover:underline">
                  Allow reading
                </button>
              )}
            </p>
          ) : null}
          <p className="mt-1.5 flex flex-wrap items-center gap-2">
            <span className="h-[7px] w-[7px] rounded-full" style={{ backgroundColor: plan.accReadAt ? "var(--green)" : "var(--faint)" }} />
            Autodesk ACC <span className="text-[var(--faint)]">· {plan.accReadAt ? `read ${when(plan.accReadAt)}` : "not read yet"}</span>
            <button type="button" disabled={asked} onClick={readAcc} className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline disabled:text-[var(--faint)] disabled:no-underline">
              <RefreshCw size={11} className={asked ? "animate-spin" : ""} /> {asked ? "SyncHub is reading ACC" : "Read now"}
            </button>
          </p>
          {e57Supported() && (
            <button
              type="button"
              onClick={async () => {
                const h = await pickE57Folder().catch(() => null);
                if (h) await readE57(true);
              }}
              className="mt-2 inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
            >
              <FolderPlus size={12} /> {e57 ? "Change the E57 folder" : "Add your E57 folder"}
            </button>
          )}
        </div>
        <Stat label="To upload" value={`${T.toUploadFiles} files`} hint={T.toUploadFiles ? `${size(T.toUploadBytes)} · ${T.projectsToUpload} ${T.projectsToUpload === 1 ? "project" : "projects"}` : "Nothing ready to upload"} />
        <Stat label="Uploaded and checked" value={`${T.onAccFiles} files`} hint={plan.accReadAt ? `ACC read ${when(plan.accReadAt)}` : "ACC not read yet"} />
        <Stat
          label="Uploading now"
          value={T.uploading ? (T.uploading.files > 1 ? `${T.uploading.files} files together` : T.uploading.n) : "Nothing"}
          hint={T.uploading ? `P${T.uploading.no}${T.uploading.note && T.uploading.files === 1 ? ` · ${T.uploading.note}` : ""}` : plan.run.queue.length ? `Next: ${plan.run.queue.map((n) => `P${n}`).join(", ")}` : plan.run.on ? (T.toUploadFiles ? "Goes on within 15 minutes" : "Everything certain is on ACC") : "The backup is off"}
          small
        />
        <div className="flex flex-col justify-center gap-2">
          {plan.run.on || plan.run.queue.length ? (
            <button type="button" disabled={!!busy} onClick={() => post({ action: "run", on: false })} title="Stops after the files that are uploading now" className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] px-4 text-sm font-medium">
              <Pause size={14} /> Pause backup
            </button>
          ) : null}
          {T.uploading && (
            <button type="button" disabled={!!busy} onClick={() => post({ action: "run", on: false, now: true })} title="Cuts off the upload that is running; those files start again from 0% next time" className="inline-flex h-8 items-center justify-center rounded-lg border border-[var(--red)]/50 px-4 text-[12px] font-medium text-[var(--red)]">
              Stop now
            </button>
          )}
          {!plan.run.on && (
            <button
              type="button"
              disabled={!!busy || !plan.accReadAt}
              onClick={() => post({ action: "run", on: true })}
              title={plan.accReadAt ? "Uploads everything certain, now and whenever new files come" : "SyncHub has not read ACC yet"}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[#06121f] disabled:opacity-40"
            >
              <Play size={14} /> Automatic backup
            </button>
          )}
          <p className="text-center text-[11px] text-[var(--faint)]">{plan.run.on ? `Automatic is on${plan.run.by ? ` (${plan.run.by})` : ""}` : "Automatic is off"}</p>
        </div>
      </div>
      {say && <p className="mb-3 text-[12px] text-[var(--accent)]">{say}</p>}

      {!plan.accReadAt && (
        <p className="mb-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[12.5px] text-[var(--muted)]">
          SyncHub has not read ACC yet, so nothing can be matched or uploaded. SyncHub reads ACC at 10:30 and 18:00, or now with &quot;Read now&quot; under Sources (Autodesk ACC must be signed in in that Chrome).
        </p>
      )}
      {err && <p className="mb-3 text-xs text-[var(--red)]">{err}</p>}

      {/* Questions */}
      {plan.asks.length > 0 && (
        <div className="mb-4 rounded-xl border border-[var(--amber)]/40 bg-[var(--amber)]/[0.06] px-3.5 py-3">
          <p className="text-[13px] font-semibold text-[var(--amber)]">Needs your confirmation ({plan.asks.length}): nothing goes to these places until you answer</p>
          <ul className="mt-1">
            {plan.asks.slice(0, 30).map((a) => (
              <AskRow key={a.id} a={a} plan={plan} busy={!!busy} post={post} />
            ))}
          </ul>
          {plan.asks.length > 30 && <p className="pt-2 text-xs text-[var(--faint)]">{plan.asks.length - 30} more after these</p>}
        </div>
      )}

      <div className="mb-3 flex flex-col gap-2.5">
        <SearchBox value={q} onChange={setQ} placeholder="Project, client, file" className="w-full sm:w-72" />
        <ChipRow>
          {(
            [
              ["all", "All"],
              ["toUpload", "To upload"],
              ["uploading", "Uploading"],
              ["upToDate", "Up to date"],
              ["confirm", "Needs confirmation"],
              ["noClient", "Client not on ACC"],
              ["problem", "Problems"],
            ] as [Show, string][]
          ).map(([k, l]) => (
            <Chip key={k} active={show === k} onClick={() => setShow(k)} count={count(k)} tone={k === "problem" ? "red" : "accent"}>
              {l}
            </Chip>
          ))}
        </ChipRow>
      </div>

      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <div className="hidden h-8 grid-cols-[minmax(0,2.3fr)_minmax(0,1.2fr)_minmax(0,1.5fr)_minmax(0,1.6fr)_1rem] items-center gap-4 border-b border-[var(--border)] px-3.5 text-[11px] text-[var(--faint)] md:grid">
          <span className="pl-6">Project</span>
          <span>ACC project</span>
          <span>Files</span>
          <span>Backup</span>
          <span />
        </div>
        {!list.length && <p className="px-4 py-6 text-sm text-[var(--muted)]">{plan.projects.length ? "No project matches." : "No RCS or E57 files found yet: add the project drives on the Data page and your E57 folder above."}</p>}
        {list.map((p) => (
          <ProjectRow key={p.no} p={p} plan={plan} open={open === p.no} onToggle={() => setOpen((o) => (o === p.no ? null : p.no))} run={plan.run} busy={!!busy} post={post} />
        ))}
      </div>

      <Learned plan={plan} busy={!!busy} post={post} />
      <TestUpload plan={plan} busy={!!busy} post={post} />
    </div>
  );
}

function Stat({ label, value, hint, small }: { label: string; value: string; hint?: string; small?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
      <p className="text-[12px] text-[var(--muted)]">{label}</p>
      <p className={`mt-1 truncate font-semibold ${small ? "text-sm" : "text-lg"}`} title={value}>
        {value}
      </p>
      {hint && <p className="text-[11.5px] text-[var(--faint)]">{hint}</p>}
    </div>
  );
}

function AskRow({ a, plan, busy, post }: { a: Ask; plan: BackupPlan; busy: boolean; post: (b: Record<string, unknown>) => Promise<void> }) {
  const [v, setV] = useState("");
  const [choose, setChoose] = useState(false);
  const btn = "rounded-md border px-2.5 py-1 text-xs disabled:opacity-40";
  const ok = `${btn} border-[var(--green)]/60 text-[var(--green)]`;
  const plain = `${btn} border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]`;
  let controls: React.ReactNode = null;
  if (a.type === "client")
    controls = (
      <>
        <select value={v} onChange={(e) => setV(e.target.value)} className={`${inputClass} h-8 text-xs`} style={{ width: "auto", maxWidth: "18rem" }} aria-label="ACC project">
          <option value="">Pick the ACC project…</option>
          {a.choices.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <button type="button" disabled={busy || !v} onClick={() => post({ action: "client", client: a.client, acc: v })} className={ok}>
          ✓ Save
        </button>
      </>
    );
  else if (a.type === "same")
    controls = (
      <>
        <button type="button" disabled={busy} onClick={() => post({ action: "folder", no: a.no, accProject: a.accProject, folder: a.folder })} className={ok}>
          ✓ Same project
        </button>
        <button type="button" disabled={busy} onClick={() => post({ action: "notSame", no: a.no })} className={plain}>
          No
        </button>
      </>
    );
  else if (a.type === "pick")
    controls = a.choices.map((c) => (
      <button key={c.accProject + c.folder} type="button" disabled={busy} onClick={() => post({ action: "folder", no: a.no, accProject: c.accProject, folder: c.folder })} className={plain}>
        {c.accProject} › {c.folder}
      </button>
    ));
  else if (a.type === "create")
    controls = (
      <>
        {a.choices.length > 1 && (
          <select value={v || a.accProject} onChange={(e) => setV(e.target.value)} className={`${inputClass} h-8 text-xs`} style={{ width: "auto", maxWidth: "18rem" }} aria-label="In ACC project">
            {a.choices.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
        <button type="button" disabled={busy} onClick={() => post({ action: "create", no: a.no, accProject: v || a.accProject, folder: a.folder })} className={ok}>
          ✓ Create
        </button>
      </>
    );
  else if (a.type === "sub")
    controls = (
      <>
        <select value={v} onChange={(e) => setV(e.target.value)} className={`${inputClass} h-8 text-xs`} style={{ width: "auto", maxWidth: "18rem" }} aria-label="Sub-project">
          <option value="">Pick…</option>
          {a.choices.map((c) => (
            <option key={c.no || "main"} value={c.no || "__main"}>
              {c.no ? `P${c.no} ${c.name}` : c.name}
            </option>
          ))}
        </select>
        <button type="button" disabled={busy || !v} onClick={() => post({ action: "sub", no: a.no, segment: a.segment, sub: v === "__main" ? "" : v })} className={ok}>
          ✓ Save
        </button>
      </>
    );
  else if (a.type === "kind")
    controls = [...KINDS, "E57" as const].map((k) => (
      <button key={k} type="button" disabled={busy} onClick={() => post({ action: "kind", no: a.no, segment: a.segment, kind: k })} className={plain}>
        {k}
      </button>
    ));
  else if (a.type === "e57")
    controls = (
      <>
        <input value={v} onChange={(e) => setV(e.target.value.replace(/[^\d-]/g, ""))} placeholder="Project no., e.g. 804" className={`${inputClass} h-8 text-xs`} style={{ width: "10rem" }} />
        <button type="button" disabled={busy || !/^\d{3,4}(-\d{1,3})?$/.test(v)} onClick={() => post({ action: "e57", file: a.file, no: v })} className={ok}>
          ✓ Save
        </button>
      </>
    );
  const proj = "no" in a && ["client", "create", "pick", "same"].includes(a.type) ? plan.projects.find((x) => x.no === a.no) || null : null;
  return (
    <li className="border-t border-[var(--amber)]/15 py-2 text-[12.5px] first:border-t-0">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <span className="min-w-0">{a.text}</span>
        <span className="flex shrink-0 flex-wrap items-center gap-1.5">
          {controls}
          {proj && (
            <button type="button" onClick={() => setChoose((x) => !x)} className={plain}>
              Choose place…
            </button>
          )}
        </span>
      </div>
      {proj && choose && (
        <div className="mt-2">
          <PlacePicker p={proj} plan={plan} busy={busy} post={post} onDone={() => setChoose(false)} />
        </div>
      )}
    </li>
  );
}

function ProjectRow({ p, plan, open, onToggle, run, busy, post }: { p: PlanProject; plan: BackupPlan; open: boolean; onToggle: () => void; run: BackupPlan["run"]; busy: boolean; post: (b: Record<string, unknown>) => Promise<void> }) {
  const [choose, setChoose] = useState(false);
  const st = STATE[p.state];
  const c = p.counts;
  const part = (n: number) => `${c.files ? (n / c.files) * 100 : 0}%`;
  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={`grid w-full gap-1 border-b border-[var(--border)] px-3.5 py-2 text-left hover:bg-white/[0.02] md:h-10 md:grid-cols-[minmax(0,2.3fr)_minmax(0,1.2fr)_minmax(0,1.5fr)_minmax(0,1.6fr)_1rem] md:items-center md:gap-4 md:py-0 ${open ? "bg-white/[0.03]" : ""}`}
      >
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="self-center text-[var(--faint)]">{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span>
          <span className="num shrink-0 text-[12.5px] font-semibold text-[var(--accent)]">P{p.no}</span>
          <span className="truncate text-[13px] font-medium">{p.name}</span>
          <span className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--faint)]">{[p.client, p.status].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="truncate text-[12px]">{p.accProject || <span className="text-[var(--faint)]">—</span>}</span>
        <span className="truncate text-[12px]">
          {[c.toUpload && `${c.toUpload} to upload`, c.uploading && `${c.uploading} uploading`, c.waiting && `${c.waiting} waiting`, c.failed && `${c.failed} failed`, c.onAcc && `${c.onAcc} checked`].filter(Boolean).join(" · ") || "—"}
        </span>
        <span className="flex min-w-0 items-center gap-2 text-[12px]">
          <span className="flex h-1.5 min-w-[4rem] flex-1 overflow-hidden rounded-full bg-[var(--surface-2)]">
            <span style={{ width: part(c.onAcc), backgroundColor: "color-mix(in srgb, var(--green) 70%, var(--surface-2))" }} />
            <span style={{ width: part(c.uploading), backgroundColor: "var(--accent)" }} />
            <span style={{ width: part(c.failed), backgroundColor: "var(--red)" }} />
            <span style={{ width: part(c.waiting), backgroundColor: "var(--amber)" }} />
          </span>
          <span className="shrink-0" style={{ color: st.color }}>
            {st.label}
          </span>
        </span>
        <span className="hidden justify-end text-[var(--faint)] md:flex">{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
      </button>
      {open && (
        <div className="border-b border-[var(--border)] bg-[var(--bg)] px-3.5 py-4 md:pl-12">
          {(p.counts.toUpload > 0 || p.counts.failed > 0 || run.queue.includes(p.no)) && (
            <div className="mb-3 flex flex-wrap items-center gap-3">
              {run.queue.includes(p.no) ? (
                <>
                  <span className="text-[12px] text-[var(--accent)]">{p.counts.uploading ? "Backing up this project" : run.queue[0] === p.no ? "Starting" : "Waiting for its turn"}</span>
                  <button type="button" disabled={busy} onClick={() => post({ action: "run", on: false, only: p.no })} className="text-[12px] text-[var(--muted)] hover:text-[var(--text)]">
                    Take it out
                  </button>
                </>
              ) : (
                <button type="button" disabled={busy} onClick={() => post({ action: "run", on: true, only: p.no })} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 text-[12px] font-semibold text-[#06121f] disabled:opacity-40">
                  Back up this project now ({p.counts.toUpload + p.counts.failed} {p.counts.toUpload + p.counts.failed === 1 ? "file" : "files"}, {size(p.counts.bytesToUpload)})
                </button>
              )}
            </div>
          )}
          <p className="mb-3 flex flex-wrap items-center gap-x-1.5 text-[12px] text-[var(--muted)]">
            {p.accProject ? (
              <>
                <b className="font-medium text-[var(--text)]">{p.accProject}</b> › Project Files › Active ›{p.parent ? ` ${p.parent} ›` : ""}{" "}
                <b className="font-medium text-[var(--text)]">{p.folder || "?"}</b>
                {!p.folderExists && p.folder && <span className="rounded bg-[var(--accent-soft)] px-1.5 text-[10.5px] text-[var(--accent)]">will be created with Incoming, Milestones, WIP, Shared</span>}
                <span>› Incoming › Point Cloud</span>
              </>
            ) : (
              <span>{p.why}</span>
            )}
          </p>
          <div className="mb-3">
            {choose ? (
              <PlacePicker p={p} plan={plan} busy={busy} post={post} onDone={() => setChoose(false)} />
            ) : (
              <button type="button" onClick={() => setChoose(true)} className="text-[12px] text-[var(--accent)] hover:underline">
                Choose the place on ACC by hand…
              </button>
            )}
          </div>
          {p.groups.map((g) => (
            <div key={`${g.place}|${g.kind}`} className="mb-2.5 overflow-hidden rounded-lg border border-[var(--border)]">
              <p className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface)] px-3 py-1.5 text-[12.5px] font-medium">
                <span>
                  {g.subFolder && <span className="text-[var(--muted)]">{g.subFolder}{g.subChosen ? " (chosen)" : ""} › … › </span>}
                  {g.kind}
                  {!g.exists && <span className="ml-1.5 rounded bg-[var(--accent-soft)] px-1.5 text-[10.5px] font-normal text-[var(--accent)]">folder will be created</span>}
                </span>
                <span className="flex items-center gap-3 text-[11px] font-normal text-[var(--faint)]">
                  <SubPicker p={p} g={g} plan={plan} busy={busy} post={post} />
                  {g.files.length} {g.files.length === 1 ? "file" : "files"}
                </span>
              </p>
              {g.files.map((f) => (
                <div key={f.key} className="grid gap-1 border-t border-[var(--border)] px-3 py-1.5 text-[12px] md:grid-cols-[minmax(0,2.2fr)_4.5rem_minmax(0,1.6fr)_minmax(0,1.5fr)] md:items-center md:gap-3">
                  <span className="truncate" title={f.n}>
                    {f.n}
                  </span>
                  <span className="num text-[var(--muted)]">{size(f.s)}</span>
                  <span className="truncate text-[11px] text-[var(--faint)]" title={f.from}>
                    {f.from}
                  </span>
                  <span className="flex items-center gap-1.5" style={{ color: FILE[f.state].color }}>
                    <span className="h-[7px] w-[7px] rounded-full" style={{ backgroundColor: FILE[f.state].color }} />
                    {FILE[f.state].label}
                    {f.note && (
                      <span className="min-w-0 truncate text-[11px] text-[var(--faint)]" title={f.note}>
                        · {f.note}
                        {f.later ? " (automatic tries again later)" : ""}
                      </span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          ))}
          <p className="text-[11.5px] text-[var(--faint)]">
            &quot;Checked on ACC&quot; only when SyncHub finds the file in this project&apos;s Point Cloud folders with the same name and size. Nothing on ACC is replaced or deleted.
          </p>
        </div>
      )}
    </>
  );
}

// Your answers, used for every match; forget one to be asked again.
function Learned({ plan, busy, post }: { plan: BackupPlan; busy: boolean; post: (b: Record<string, unknown>) => Promise<void> }) {
  const L = plan.learned;
  const rows: { what: keyof BackupPlan["learned"]; key: string; from: string; to: string; by: string; at: string }[] = [
    ...Object.entries(L.clients).map(([k, v]) => ({ what: "clients" as const, key: k, from: `Client "${k}"`, to: `ACC project "${v.acc}"`, by: v.by, at: v.at })),
    ...Object.entries(L.folders).map(([k, v]) => ({ what: "folders" as const, key: k, from: `P${k}`, to: v.folder ? `${v.accProject} › ${v.parent ? `${v.parent} › ` : ""}${v.folder}` : "Not the folder found by number", by: v.by, at: v.at })),
    ...Object.entries(L.create).map(([k, v]) => ({ what: "create" as const, key: k, from: `P${k}`, to: `Create ${v.accProject} › ${v.parent ? `${v.parent} › ` : ""}${v.folder}`, by: v.by, at: v.at })),
    ...Object.entries(L.subFolders || {}).map(([k, v]) => ({ what: "subFolders" as const, key: k, from: `P${k.split("|")[0]} ${k.split("|").slice(1).filter(Boolean).join(" ") || "files"}`, to: v.name === "." ? "The project folder itself" : `Sub-folder "${v.name}"`, by: v.by, at: v.at })),
    ...Object.entries(L.subs).map(([k, v]) => ({ what: "subs" as const, key: k, from: `P${k.split("|")[0]} drive folder "${k.split("|")[1]}"`, to: v.sub ? `P${v.sub}` : "Main project", by: v.by, at: v.at })),
    ...Object.entries(L.kinds).map(([k, v]) => ({ what: "kinds" as const, key: k, from: `P${k.split("|")[0]} drive folder "${k.split("|")[1]}"`, to: v.kind, by: v.by, at: v.at })),
    ...Object.entries(L.e57).map(([k, v]) => ({ what: "e57" as const, key: k, from: `E57 "${k.split("/").pop()}"`, to: `P${v.no}`, by: v.by, at: v.at })),
  ];
  if (!rows.length) return null;
  return (
    <div className="mt-6">
      <h3 className="mb-2 text-[13px] font-semibold">Learned (used for every match)</h3>
      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        {rows.map((r) => (
          <div key={`${r.what}|${r.key}`} className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1.4fr)_minmax(0,1fr)_4rem] items-center gap-3 border-b border-[var(--border)] px-3.5 py-2 text-[12.5px] last:border-b-0">
            <span className="truncate">{r.from}</span>
            <span className="truncate">→ {r.to}</span>
            <span className="truncate text-[11.5px] text-[var(--faint)]">
              {r.by} · {when(r.at)}
            </span>
            <button type="button" disabled={busy} onClick={() => post({ action: "forget", what: r.what, key: r.key })} className="justify-self-end text-xs text-[var(--muted)] hover:text-[var(--red)]">
              Forget
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// A test upload: one small file into one folder you name (created if it is
// missing), to check that uploading works before starting the backup.
function TestUpload({ plan, busy, post }: { plan: BackupPlan; busy: boolean; post: (b: Record<string, unknown>) => Promise<void> }) {
  const [project, setProject] = useState("BIMstream_Data Transfer");
  const [path, setPath] = useState("Ivion Bundles / test");
  const file = useMemo(
    () =>
      plan.projects
        .flatMap((p) => p.groups.flatMap((g) => g.files))
        .filter((f) => f.src === "T:" && /\.rcs$/i.test(f.n) && f.s > 0)
        .sort((a, b) => a.s - b.s)[0] || null,
    [plan]
  );
  const t = plan.test;
  const segs = path.split(/[/›>]/).map((x) => x.trim()).filter(Boolean);
  const tone = t?.state === "verified" ? "var(--green)" : t?.state === "failed" ? "var(--red)" : "var(--accent)";
  const label = t ? { queued: "Waiting for SyncHub", uploading: "Uploading", verified: "Uploaded and checked", failed: "Failed" }[t.state] : "";
  return (
    <div className="mt-6">
      <h3 className="mb-2 text-[13px] font-semibold">Test upload</h3>
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 text-[12.5px]">
        <p className="text-[var(--muted)]">One file into one folder, to check uploading before the backup. The last folder is created if it is missing; nothing else on ACC is changed.</p>
        <div className="mt-3 grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <label className="text-[11.5px] text-[var(--faint)]">
            ACC project
            <input value={project} onChange={(e) => setProject(e.target.value)} className={`${inputClass} mt-1 h-9 text-[12.5px]`} />
          </label>
          <label className="text-[11.5px] text-[var(--faint)]">
            Folder (under Project Files)
            <input value={path} onChange={(e) => setPath(e.target.value)} className={`${inputClass} mt-1 h-9 text-[12.5px]`} />
          </label>
        </div>
        <p className="mt-2.5">
          File:{" "}
          {file ? (
            <>
              <b className="font-medium">{file.n}</b> <span className="text-[var(--muted)]">{size(file.s)}</span> <span className="text-[11.5px] text-[var(--faint)]">· {file.from}</span>
            </>
          ) : (
            <span className="text-[var(--faint)]">no RCS file found on the drives yet</span>
          )}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={busy || !file || !project.trim() || !segs.length || t?.state === "queued" || t?.state === "uploading"}
            onClick={() => file && post({ action: "test", project: project.trim(), path: segs, create: [segs[segs.length - 1]], file: { key: file.key, n: file.n, s: file.s, src: file.src, where: file.where, p: file.p } })}
            className="h-9 rounded-lg border border-[var(--accent)]/60 px-3.5 text-[12.5px] font-medium text-[var(--accent)] disabled:opacity-40"
          >
            Run test upload
          </button>
          {t && (
            <span className="flex min-w-0 items-center gap-1.5" style={{ color: tone }}>
              <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ backgroundColor: tone }} />
              {label}: {t.file.n} → {t.project} › {t.path.join(" › ")}
              {t.note && <span className="truncate text-[11.5px] text-[var(--faint)]">· {t.note}</span>}
              <span className="shrink-0 text-[11px] text-[var(--faint)]">· {when(t.at)}</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

// Choose the place by hand: ACC project › (grouping folder, e.g. "Chase
// Banks") › an existing project folder, or a new one you name. Remembered.
function PlacePicker({ p, plan, busy, post, onDone }: { p: PlanProject; plan: BackupPlan; busy: boolean; post: (b: Record<string, unknown>) => Promise<void>; onDone: () => void }) {
  const names = useMemo(() => {
    const set = new Set(plan.accTree.map((t) => t.name));
    for (const a of plan.asks) if (a.type === "client" || a.type === "create") a.choices.forEach((c) => set.add(c));
    if (p.accProject) set.add(p.accProject);
    return [...set].sort();
  }, [plan, p.accProject]);
  const [proj, setProj] = useState(p.accProject || "");
  const tree = plan.accTree.find((t) => t.name === proj);
  const [group, setGroup] = useState(p.parent || "");
  const folders = (tree?.folders || []).filter((f) => (f.parent || "") === group);
  const [folder, setFolder] = useState(p.folderExists && p.folder ? p.folder : "__new");
  const [name, setName] = useState(p.folder || `${p.no}_${p.name}`);
  const isNew = folder === "__new" || !folders.some((f) => f.name === folder);
  const sel = `${inputClass} h-8 text-xs`;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-[12px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <select value={proj} onChange={(e) => { setProj(e.target.value); setGroup(""); setFolder("__new"); }} className={sel} style={{ width: "auto", maxWidth: "16rem" }} aria-label="ACC project">
          <option value="">ACC project…</option>
          {names.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <span className="text-[var(--faint)]">› Project Files › Active ›</span>
        <select value={group} onChange={(e) => { setGroup(e.target.value); setFolder("__new"); }} className={sel} style={{ width: "auto", maxWidth: "14rem" }} aria-label="Grouping folder">
          <option value="">(directly in Active)</option>
          {(tree?.groups || []).map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <span className="text-[var(--faint)]">›</span>
        <select value={isNew ? "__new" : folder} onChange={(e) => setFolder(e.target.value)} className={sel} style={{ width: "auto", maxWidth: "18rem" }} aria-label="Project folder">
          <option value="__new">New folder…</option>
          {folders.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
        {isNew && <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New folder name" className={sel} style={{ width: "18rem" }} aria-label="New folder name" />}
      </div>
      {proj && (
        <p className="flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--faint)]">
          {plan.readFirst.some((r) => r.name === proj) ? (
            <span className="text-[var(--accent)]">SyncHub is reading {proj}&apos;s folders: they show here in a minute or two.</span>
          ) : (
            <>
              {tree ? `${tree.folders.length} project folders read in ${proj}.` : `SyncHub has not read ${proj}'s folders yet.`}
              <button type="button" disabled={busy} onClick={() => post({ action: "readAcc", name: proj })} className="text-[var(--accent)] hover:underline">
                Read {proj} now
              </button>
            </>
          )}
        </p>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={busy || !proj || (isNew ? !name.trim() : !folder)}
          onClick={async () => {
            await post({ action: "place", no: p.no, accProject: proj, parent: group || undefined, folder: isNew ? name.trim() : folder, create: isNew });
            onDone();
          }}
          className="rounded-md border border-[var(--green)]/60 px-2.5 py-1 text-xs text-[var(--green)] disabled:opacity-40"
        >
          ✓ Use this place{isNew ? " (new folder, with Incoming, Milestones, WIP, Shared)" : ""}
        </button>
        <button type="button" onClick={onDone} className="text-xs text-[var(--muted)] hover:text-[var(--text)]">
          Cancel
        </button>
      </div>
    </div>
  );
}

// A group's sub-folder inside the project folder: an existing one, the
// project folder itself, or a new one you name. Remembered.
function SubPicker({ p, g, plan, busy, post }: { p: PlanProject; g: PlanProject["groups"][number]; plan: BackupPlan; busy: boolean; post: (b: Record<string, unknown>) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const subs = plan.accTree.find((t) => t.name === p.accProject)?.folders.find((f) => f.name === p.folder)?.subs || [];
  const [v, setV] = useState(g.subFolder || ".");
  const [name, setName] = useState("");
  if (!p.folder) return null;
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-[var(--accent)] hover:underline" title={`A site or sub-project folder inside the project folder for these ${g.kind} files (Incoming › Point Cloud › ${g.kind} is made inside it by itself)`}>
        Site folder…
      </button>
    );
  const sel = `${inputClass} h-7 text-[11.5px]`;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <select value={v} onChange={(e) => setV(e.target.value)} className={sel} style={{ width: "auto", maxWidth: "15rem" }} aria-label="Sub-folder">
        <option value=".">The project folder itself</option>
        {subs.map((x) => (
          <option key={x} value={x}>
            {x}
          </option>
        ))}
        {g.subFolder && !subs.includes(g.subFolder) && <option value={g.subFolder}>{g.subFolder} (new)</option>}
        <option value="__new">New site folder…</option>
      </select>
      {v === "__new" && <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Site folder, e.g. 769-xx_FL08-Tallahassee" className={sel} style={{ width: "16rem" }} />}
      <span className="text-[var(--faint)]">› Incoming › Point Cloud › {g.kind}</span>
      <button
        type="button"
        disabled={busy || (v === "__new" && !name.trim())}
        onClick={async () => {
          await post({ action: "subFolder", no: p.no, place: g.place, kind: g.kind, name: v === "__new" ? name.trim() : v });
          setOpen(false);
        }}
        className="rounded border border-[var(--green)]/60 px-2 py-0.5 text-[var(--green)] disabled:opacity-40"
      >
        ✓
      </button>
      {g.subChosen && (
        <button type="button" disabled={busy} onClick={() => post({ action: "subFolder", no: p.no, place: g.place, kind: g.kind, name: "" }).then(() => setOpen(false))} className="text-[var(--muted)] hover:text-[var(--text)]">
          Automatic
        </button>
      )}
      <button type="button" onClick={() => setOpen(false)} className="text-[var(--muted)] hover:text-[var(--text)]">
        ✕
      </button>
    </span>
  );
}
