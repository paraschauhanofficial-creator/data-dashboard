"use client";

import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { inputClass } from "@/components/ui/Controls";
import { authFetch } from "@/lib/auth-fetch";
import { subscribeUpdates } from "@/lib/use-snapshot";
import { DRIVE_CHOICES, IVION_CHOICES, TEAM_CHOICES, type ManualEntry, type ManualField, type ManualStore } from "@/lib/project-manual-types";

// Values set by hand for projects, and project notes (Projects and Data pages).
// One small read when the page opens; other open pages hear of changes.
export function useManual() {
  const [store, setStore] = useState<ManualStore>({ projects: {} });
  const load = useCallback(async () => {
    const res = await authFetch("/api/project-manual").catch(() => null);
    if (res?.ok) setStore((await res.json()) as ManualStore);
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    const off = subscribeUpdates((names) => names.includes("project-manual") && void load());
    return () => {
      clearTimeout(t);
      off?.();
    };
  }, [load]);
  const post = useCallback(async (body: Record<string, unknown>) => {
    const res = await authFetch("/api/project-manual", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const b = res ? await res.json().catch(() => null) : null;
    if (!res?.ok || !b?.entry) return false;
    setStore((s) => ({ ...s, projects: { ...s.projects, [String(body.no)]: b.entry as ManualEntry } }));
    return true;
  }, []);
  return { store, post };
}

const when = (iso?: string) => {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) : "";
};

// "Set by hand": the chosen fields, each Automatic or a value.
export function ManualFields({
  no,
  entry,
  fields,
  auto,
  post,
  children,
}: {
  no: string;
  entry: ManualEntry | undefined;
  fields: ManualField[];
  auto: Partial<Record<ManualField, string>>; // what SyncHub says, shown next to "Automatic"
  post: (b: Record<string, unknown>) => Promise<boolean>;
  children?: React.ReactNode; // more rows (Revit check)
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = async (field: ManualField, value: string | null) => {
    setBusy(true);
    setErr("");
    const ok = await post({ action: "set", no, field, value });
    setBusy(false);
    if (!ok) setErr("Could not save. Try again.");
  };
  const choices: Record<Exclude<ManualField, "folder">, { v: string; label: string }[]> = { team: TEAM_CHOICES, ivion: IVION_CHOICES, drive: DRIVE_CHOICES };
  const label: Record<ManualField, string> = { team: "Team", ivion: "IVION", drive: "Drives", folder: "Folder" };
  const pick = "rounded-md border px-2 py-[3px] text-[11.5px] transition-colors disabled:opacity-50";
  const hand = fields.some((f) => !!entry?.[f]);
  return (
    <div className="min-w-0">
      <h4 className="mb-2 text-[11.5px] font-medium text-[var(--muted)]">Set by hand</h4>
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-xs">
        {fields.map((f) =>
          f === "folder" ? (
            <FolderField key={f} value={entry?.folder?.path || ""} auto={auto.folder} disabled={busy} onSave={(v) => set("folder", v || null)} />
          ) : (
            <div key={f} className="contents">
              <span className="text-[var(--muted)]">{label[f]}</span>
              <span className="flex flex-wrap gap-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => set(f, null)}
                  title={auto[f] ? `SyncHub: ${auto[f]}` : undefined}
                  className={`${pick} ${!entry?.[f] ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]" : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"}`}
                >
                  Automatic{auto[f] ? <span className="text-[var(--faint)]"> · {auto[f]}</span> : null}
                </button>
                {choices[f].map((c) => {
                  const on = (entry?.[f] as { state?: string } | null | undefined)?.state === c.v;
                  return (
                    <button
                      key={c.v}
                      type="button"
                      disabled={busy}
                      onClick={() => set(f, c.v)}
                      className={`${pick} ${on ? "border-[var(--amber)] bg-[var(--amber)]/10 text-[var(--text)]" : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"}`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </span>
            </div>
          )
        )}
        {children}
      </div>
      <p className="mt-2 text-[11.5px] text-[var(--faint)]">
        {hand
          ? `Set by hand: ${fields
              .filter((f) => entry?.[f])
              .map((f) => `${label[f]} by ${entry![f]!.by}, ${when(entry![f]!.at)}`)
              .join("; ")}. Stays until set back to Automatic.`
          : "SyncHub keeps these up to date. Anything set by hand gets an amber dot and stays until set back to Automatic."}
      </p>
      {err && <p className="mt-1 text-xs text-[var(--red)]">{err}</p>}
    </div>
  );
}

function FolderField({ value, auto, disabled, onSave }: { value: string; auto?: string; disabled: boolean; onSave: (v: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState("");
  return (
    <>
      <span className="text-[var(--muted)]">Folder</span>
      {editing ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await onSave(v.trim());
            setEditing(false);
          }}
          className="flex gap-1.5"
        >
          <input autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditing(false)} placeholder="T: Projects: 2611BS_807_…" className={`${inputClass} h-8 flex-1 text-xs`} />
          <button type="submit" disabled={disabled} className="rounded-md border border-[var(--border)] px-2.5 text-[var(--accent)]">
            Save
          </button>
          <button type="button" onClick={() => setEditing(false)} className="px-1 text-[var(--faint)]">
            Cancel
          </button>
        </form>
      ) : (
        <span className="flex min-w-0 items-center gap-2">
          <span className={`min-w-0 truncate ${value ? "" : "text-[var(--faint)]"}`} title={value || auto}>
            {value || auto || "No folder found"}
            {value && <span className="ml-1 text-[var(--amber)]">· set by hand</span>}
          </span>
          <button
            type="button"
            onClick={() => {
              setV(value);
              setEditing(true);
            }}
            className="shrink-0 text-[var(--accent)] hover:underline"
          >
            {value ? "Edit" : "Set"}
          </button>
          {value && (
            <button type="button" disabled={disabled} onClick={() => onSave("")} className="shrink-0 text-[var(--faint)] hover:text-[var(--text)]">
              Clear
            </button>
          )}
        </span>
      )}
    </>
  );
}

// Project notes: who wrote what, when; add and delete.
export function ProjectNotes({ no, entry, post }: { no: string; entry: ManualEntry | undefined; post: (b: Record<string, unknown>) => Promise<boolean> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const notes = entry?.notes || [];
  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    const ok = await post({ no, ...body });
    setBusy(false);
    return ok;
  };
  return (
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
                  disabled={busy}
                  onClick={() => confirm("Delete this note?") && run({ action: "unnote", id: n.id })}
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
          if (text.trim() && (await run({ action: "note", text }))) setText("");
        }}
        className="flex items-end gap-2"
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) (e.currentTarget.form as HTMLFormElement | null)?.requestSubmit();
          }}
          rows={2}
          placeholder="Add a note…"
          className={`${inputClass} min-h-[2.5rem] flex-1 resize-y text-[12.5px]`}
        />
        <button type="submit" disabled={!text.trim() || busy} className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs text-[var(--accent)] disabled:opacity-40">
          Add
        </button>
      </form>
    </div>
  );
}
