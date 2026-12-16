"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

// Two-factor sign-in, after the password:
// - first time: set up an authenticator app (scan the QR code), then enter its code;
// - every later sign-in: enter the 6-digit code from the app.
type Mode =
  | { kind: "loading" }
  | { kind: "setup"; factorId: string; qr: string; secret: string }
  | { kind: "verify"; factorId: string }
  | { kind: "failed"; message: string };

export default function MfaPage() {
  const [mode, setMode] = useState<Mode>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const started = useRef(false);

  async function start() {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      window.location.href = "/login";
      return;
    }

    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === "aal2") {
      window.location.href = "/";
      return;
    }

    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
    if (listError) {
      setMode({ kind: "failed", message: listError.message });
      return;
    }

    const ready = factors.totp.find((f) => f.status === "verified");
    if (ready) {
      setMode({ kind: "verify", factorId: ready.id });
      return;
    }

    // A setup that was started but never finished: clear it and start again.
    for (const f of factors.all.filter((f) => f.factor_type === "totp" && f.status !== "verified")) {
      await supabase.auth.mfa.unenroll({ factorId: f.id });
    }

    const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}`,
      issuer: "BIMstream Data Console",
    });
    if (enrollError || !enrolled) {
      setMode({ kind: "failed", message: enrollError?.message ?? "Could not start two-factor setup" });
      return;
    }
    setMode({ kind: "setup", factorId: enrolled.id, qr: enrolled.totp.qr_code, secret: enrolled.totp.secret });
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start();
  }, []);

  async function confirm() {
    if (mode.kind !== "setup" && mode.kind !== "verify") return;
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setBusy(true);
    setError("");
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId: mode.factorId,
      code: digits,
    });
    if (verifyError) {
      setBusy(false);
      setCode("");
      setError("That code didn't work. Check the time on your phone is correct and try the newest code.");
      return;
    }
    // Full reload, so the server sees the session that passed the code.
    window.location.href = "/";
  }

  async function signOut() {
    await supabase.auth.signOut();
    window.location.href = "/login";
  }

  const codeForm = (
    <form
      className="mt-6 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) confirm();
      }}
    >
      <div>
        <label htmlFor="mfa-code" className="mb-1.5 block text-xs font-medium text-[var(--faint)]">
          6-digit code
        </label>
        <input
          id="mfa-code"
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))}
          placeholder="123 456"
          className="num h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 text-lg tracking-[0.3em] outline-none transition-colors focus:border-[var(--accent)]"
        />
      </div>

      {error && (
        <div className="rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-3 py-2 text-sm text-[var(--red)]">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={busy}
        className="h-10 w-full rounded-lg bg-[var(--accent)] text-sm font-medium text-[#0B1017] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
      >
        {busy ? "Checking…" : mode.kind === "setup" ? "Turn on two-factor" : "Continue"}
      </button>
    </form>
  );

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-5 text-[var(--text)]">
      <div className="w-full max-w-sm py-10">
        <div className="mb-8 flex items-center gap-2.5">
          <div className="h-7 w-7 rounded-md bg-[var(--accent)]" />
          <span className="text-sm font-semibold tracking-tight">BIMstream · Data Console</span>
        </div>

        {mode.kind === "loading" && <p className="text-sm text-[var(--muted)]">Loading…</p>}

        {mode.kind === "failed" && (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">Two-factor sign-in</h1>
            <div className="mt-4 rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-3 py-2 text-sm text-[var(--red)]">
              {mode.message}
            </div>
          </>
        )}

        {mode.kind === "verify" && (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">Enter your code</h1>
            <p className="mt-1.5 text-sm text-[var(--muted)]">
              Open your authenticator app and enter the 6-digit code for BIMstream Data Console.
            </p>
            {codeForm}
            <p className="mt-4 text-xs text-[var(--faint)]">Lost your phone? Ask an admin to reset your two-factor.</p>
          </>
        )}

        {mode.kind === "setup" && (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">Set up two-factor sign-in</h1>
            <p className="mt-1.5 text-sm text-[var(--muted)]">
              The dashboard now asks for a code from your phone at each sign-in. This is a one-time setup.
            </p>
            <ol className="mt-5 list-decimal space-y-1.5 pl-5 text-sm text-[var(--muted)]">
              <li>Open Microsoft Authenticator (or Google Authenticator) on your phone.</li>
              <li>Add an account, choose &ldquo;Other&rdquo; or &ldquo;Scan a QR code&rdquo;, and scan this code.</li>
              <li>Enter the 6-digit code the app shows.</li>
            </ol>
            <div className="mt-5 flex justify-center rounded-lg bg-white p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={mode.qr} alt="QR code to add BIMstream Data Console to your authenticator app" width={180} height={180} />
            </div>
            <button
              type="button"
              onClick={() => setShowSecret((v) => !v)}
              className="mt-2 text-xs text-[var(--muted)] underline underline-offset-2"
            >
              {showSecret ? "Hide setup key" : "Can't scan? Show the setup key"}
            </button>
            {showSecret && (
              <p className="num mt-1 break-all rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs">
                {mode.secret}
              </p>
            )}
            {codeForm}
          </>
        )}

        {mode.kind !== "loading" && (
          <button
            type="button"
            onClick={signOut}
            className="mt-6 text-sm text-[var(--muted)] underline underline-offset-2 hover:text-[var(--text)]"
          >
            Sign out
          </button>
        )}
      </div>
    </main>
  );
}
