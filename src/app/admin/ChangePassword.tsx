"use client";

import { useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { inputClass } from "@/components/ui/Controls";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import { authFetch } from "@/lib/auth-fetch";
import { newPassword } from "@/lib/new-password";

type User = { id: string; email: string; full_name: string | null };

// Admin: give one account a new password (forgotten password, or a fresh start).
// The admin passes it on in person; nothing is emailed. Two-factor stays as it is.
export default function ChangePassword({ user, disabled }: { user: User; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  const who = user.full_name || user.email;

  function start() {
    setPassword(newPassword());
    setError("");
    setDone(false);
    setCopied(false);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setPassword("");
  }

  async function save() {
    if (password.length < 12) {
      setError("Use a password of at least 12 characters.");
      return;
    }
    setBusy(true);
    setError("");
    const res = await authFetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "set-password", userId: user.id, password }),
    });
    const d = res ? await res.json().catch(() => ({})) : { error: "Not signed in" };
    setBusy(false);
    if (!res || !res.ok) {
      setError(d.error || "Could not change the password");
      return;
    }
    setDone(true);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <button
        onClick={start}
        disabled={disabled}
        className="h-9 rounded-lg border border-[var(--border)] px-3 text-sm text-[var(--muted)] hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        Change
      </button>
      <Modal
        open={open}
        onClose={close}
        title={done ? "Password changed" : `Change password for ${who}`}
        subtitle={done ? undefined : user.email}
        footer={
          done ? (
            <Button variant="primary" onClick={close}>
              Done
            </Button>
          ) : (
            <>
              <Button onClick={close}>Cancel</Button>
              <Button variant="primary" onClick={save} disabled={busy}>
                {busy ? "Saving…" : "Set password"}
              </Button>
            </>
          )
        }
      >
        {done ? (
          <div className="space-y-3 text-sm">
            <p className="text-[var(--muted)]">
              Give <span className="text-[var(--text)]">{who}</span> the new password yourself. The old one no longer works. Their
              two-factor stays the same.
            </p>
            <div className="flex items-center gap-2">
              <code className="num flex-1 break-all rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base">
                {password}
              </code>
              <Button onClick={() => void copy()}>
                <Copy size={14} />
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <label htmlFor={`pw-${user.id}`} className="block text-xs font-medium text-[var(--faint)]">
              New password (made for you; you can type your own)
            </label>
            <div className="flex gap-2">
              <input
                id={`pw-${user.id}`}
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
            <p className="text-xs text-[var(--faint)]">At least 12 characters.</p>
            {error && (
              <div className="rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-3 py-2 text-sm text-[var(--red)]">{error}</div>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
