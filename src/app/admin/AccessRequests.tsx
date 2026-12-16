"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, KeyRound, RefreshCw } from "lucide-react";
import { Panel } from "@/components/ui/Page";
import { inputClass } from "@/components/ui/Controls";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import { authFetch } from "@/lib/auth-fetch";

type Req = { id: string; email: string; name: string; at: string; status: string; handledAt?: string; handledBy?: string };

// A strong password, made in the browser: 16 characters from a set without
// look-alikes (no 0/O, 1/l/I), so it can be read out or typed without mistakes.
function newPassword(): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%&*?"];
  const all = sets.join("");
  const pick = (s: string) => {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return s[a[0] % s.length];
  };
  const chars = [...sets.map(pick), ...Array.from({ length: 12 }, () => pick(all))];
  for (let i = chars.length - 1; i > 0; i--) {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    const j = a[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// People with a BIMstream Inc email who asked for access on the login page.
// "Create password" makes their account; you give them the password yourself.
export default function AccessRequests({ onCreated }: { onCreated: () => void }) {
  const [pending, setPending] = useState<Req[]>([]);
  const [handled, setHandled] = useState<Req[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<Req | null>(null);
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("staff");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ name: string; email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const res = await authFetch("/api/admin/access-requests");
    if (res && res.ok) {
      const d = await res.json();
      setPending(d.pending || []);
      setHandled(d.handled || []);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  function start(r: Req) {
    setOpen(r);
    setPassword(newPassword());
    setRole("staff");
    setError("");
    setCreated(null);
    setCopied(false);
  }

  function close() {
    setOpen(null);
    setCreated(null);
    setPassword("");
  }

  async function create() {
    if (!open) return;
    if (password.length < 12) {
      setError("Use a password of at least 12 characters.");
      return;
    }
    setBusy(true);
    setError("");
    const res = await authFetch("/api/admin/access-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", id: open.id, password, role }),
    });
    const d = res ? await res.json().catch(() => ({})) : { error: "Not signed in" };
    setBusy(false);
    if (!res || !res.ok) {
      setError(d.error || "Could not create the account");
      return;
    }
    setCreated({ name: open.name, email: open.email, password });
    await load();
    onCreated();
  }

  async function decline(r: Req) {
    if (!window.confirm(`Decline the request from ${r.name} (${r.email})? No account is made.`)) return;
    await authFetch("/api/admin/access-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "decline", id: r.id }),
    });
    await load();
  }

  async function copy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (!loaded) return null;

  return (
    <>
      <Panel className="mb-4 overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <h2 className="text-sm font-semibold">
            Access requests{pending.length ? <span className="ml-2 text-[var(--amber)]">{pending.length} waiting</span> : null}
          </h2>
          <button onClick={() => void load()} className="text-[var(--muted)] hover:text-[var(--text)]" aria-label="Refresh access requests">
            <RefreshCw size={14} />
          </button>
        </div>
        {pending.length === 0 ? (
          <p className="px-4 py-4 text-sm text-[var(--muted)]">
            No one is waiting. People with a @bimstream.com email can ask for access from the login page.
          </p>
        ) : (
          pending.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] px-4 py-3 last:border-b-0">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{r.name}</div>
                <div className="break-all text-sm text-[var(--muted)]">
                  {r.email} · asked {when(r.at)}
                </div>
              </div>
              <Button variant="primary" onClick={() => start(r)}>
                <KeyRound size={15} />
                Create password
              </Button>
              <Button onClick={() => void decline(r)}>Decline</Button>
            </div>
          ))
        )}
        {handled.length > 0 && (
          <details className="border-t border-[var(--border)] px-4 py-2.5 text-xs text-[var(--muted)]">
            <summary className="cursor-pointer select-none">Recently handled</summary>
            <ul className="mt-1.5 space-y-0.5">
              {handled.map((r) => (
                <li key={r.id}>
                  {r.name} ({r.email}): {r.status === "created" ? "account created" : "declined"}
                  {r.handledAt ? `, ${when(r.handledAt)}` : ""}
                  {r.handledBy ? ` by ${r.handledBy}` : ""}
                </li>
              ))}
            </ul>
          </details>
        )}
      </Panel>

      <Modal
        open={!!open}
        onClose={close}
        title={created ? "Account created" : `Create password for ${open?.name ?? ""}`}
        subtitle={created ? undefined : open?.email}
        footer={
          created ? (
            <Button variant="primary" onClick={close}>
              Done
            </Button>
          ) : (
            <>
              <Button onClick={close}>Cancel</Button>
              <Button variant="primary" onClick={create} disabled={busy}>
                {busy ? "Creating…" : "Create account"}
              </Button>
            </>
          )
        }
      >
        {created ? (
          <div className="space-y-3 text-sm">
            <p className="text-[var(--muted)]">
              Give <span className="text-[var(--text)]">{created.name}</span> this password yourself, in person or by phone. It is
              not shown again and nothing is emailed.
            </p>
            <div className="flex items-center gap-2">
              <code className="num flex-1 break-all rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base">
                {created.password}
              </code>
              <Button onClick={() => void copy()}>
                <Copy size={14} />
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <p className="text-[var(--muted)]">
              They sign in at the dashboard with <span className="text-[var(--text)]">{created.email}</span>. At the first sign-in they
              scan a QR code with an authenticator app; after that every sign-in asks for its 6-digit code.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label htmlFor="req-pass" className="mb-1.5 block text-xs font-medium text-[var(--faint)]">
                Password (made for you; you can change it)
              </label>
              <div className="flex gap-2">
                <input
                  id="req-pass"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputClass} num flex-1`}
                  autoComplete="off"
                  spellCheck={false}
                />
                <Button onClick={() => setPassword(newPassword())} aria-label="Make a new password">
                  <RefreshCw size={14} />
                </Button>
              </div>
              <p className="mt-1 text-xs text-[var(--faint)]">At least 12 characters.</p>
            </div>
            <div>
              <label htmlFor="req-role" className="mb-1.5 block text-xs font-medium text-[var(--faint)]">
                Role
              </label>
              <select id="req-role" value={role} onChange={(e) => setRole(e.target.value)} className={inputClass}>
                <option value="staff">Staff</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            {error && (
              <div className="rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-3 py-2 text-sm text-[var(--red)]">{error}</div>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
