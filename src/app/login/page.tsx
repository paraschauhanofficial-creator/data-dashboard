"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase-client";
import { isApproved } from "@/lib/approved";

export default function LoginPage() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [rememberMe, setRememberMe] = useState(true);

  // "Request access": people with a BIMstream Inc email ask an admin for an account.
  const [mode, setMode] = useState<"signin" | "request">("signin");
  const [reqName, setReqName] = useState("");
  const [reqEmail, setReqEmail] = useState("");
  const [reqTrap, setReqTrap] = useState(""); // hidden; people leave it empty
  const [reqBusy, setReqBusy] = useState(false);
  const [reqDone, setReqDone] = useState("");
  const [reqError, setReqError] = useState("");

  async function sendRequest() {
    setReqError("");
    const mail = reqEmail.trim().toLowerCase();
    if (!/^[a-z0-9._%+-]+@bimstream\.com$/.test(mail)) {
      setReqError("Use your BIMstream Inc email (name@bimstream.com).");
      return;
    }
    if (reqName.trim().length < 2) {
      setReqError("Enter your full name.");
      return;
    }
    setReqBusy(true);
    const res = await fetch("/api/access-request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: reqName, email: mail, website: reqTrap }),
    }).catch(() => null);
    const d = res ? await res.json().catch(() => ({})) : {};
    setReqBusy(false);
    if (!res || !res.ok) {
      setReqError(d.error || "Could not send the request. Try again.");
      return;
    }
    setReqDone(d.message || "Request sent. An admin will check it and give you a password.");
  }

  async function handleLogin() {
    setError("");
    setLoading(true);

    const supabase = createClient();

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setLoading(false);
      setError(error.message);
      return;
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("is_active")
      .eq("id", data.user.id)
      .single();

    // Only accounts an admin created (approved) and left switched on may continue.
    if (!isApproved(data.user) || !profile || profile.is_active !== true) {
      await supabase.auth.signOut();
      setLoading(false);
      setError("This account isn't active. Contact an admin.");
      return;
    }

    // Next: the 6-digit code from the authenticator app (or first-time setup).
    setLoading(false);
    router.push("/mfa");
    router.refresh();
  }

  const features = [
    {
      title: "Project tracking",
      body: "Every project from intake to delivery, in one view.",
    },
    {
      title: "IVION workflow",
      body: "Processing, alignment, and bundle backups at a glance.",
    },
    {
      title: "Queue monitoring",
      body: "See what needs attention and where work is stuck.",
    },
  ];

  return (
    <main className="flex min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {/* Left: brand / context */}
      <div className="hidden w-1/2 flex-col justify-between border-r border-[var(--border)] p-14 lg:flex">
        <div className="flex items-center gap-2.5">
          <div className="h-7 w-7 rounded-md bg-[var(--accent)]" />
          <span className="text-sm font-semibold tracking-tight">
            BIMstream · Data Console
          </span>
        </div>

        <div className="max-w-md">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">
            Centralized tracking for the data pipeline.
          </h1>
          <p className="mt-4 text-[var(--muted)]">
            From scan intake through Revit alignment, QC, and IVION hosting —
            one place to run the whole workflow.
          </p>

          <div className="mt-12 space-y-6">
            {features.map((f) => (
              <div key={f.title} className="flex gap-3">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                <div>
                  <h3 className="text-sm font-medium text-[var(--text)]">
                    {f.title}
                  </h3>
                  <p className="mt-0.5 text-sm text-[var(--muted)]">{f.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="num text-xs text-[var(--faint)]">v1.0</div>
      </div>

      {/* Right: sign-in */}
      <div className="flex w-full items-center justify-center px-5 lg:w-1/2">
        <div className="w-full max-w-sm py-10">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="h-7 w-7 rounded-md bg-[var(--accent)]" />
            <span className="text-sm font-semibold tracking-tight">BIMstream · Data Console</span>
          </div>
          {mode === "request" ? (
            <>
              <h2 className="text-2xl font-semibold tracking-tight">Request access</h2>
              <p className="mt-1.5 text-sm text-[var(--muted)]">
                For BIMstream Inc staff. An admin checks your request and gives you a password. At your first sign-in you&apos;ll set up
                two-factor with an authenticator app.
              </p>
              {reqDone ? (
                <div className="mt-8 rounded-lg border border-[var(--green)]/40 bg-[var(--green)]/10 px-3 py-2.5 text-sm text-[var(--green)]">
                  {reqDone}
                </div>
              ) : (
                <form
                  className="mt-8 space-y-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!reqBusy) sendRequest();
                  }}
                >
                  <div>
                    <label htmlFor="req-name" className="mb-1.5 block text-xs font-medium text-[var(--faint)]">
                      Full name
                    </label>
                    <input
                      id="req-name"
                      value={reqName}
                      onChange={(e) => setReqName(e.target.value)}
                      autoComplete="name"
                      maxLength={80}
                      className="h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 text-base outline-none transition-colors focus:border-[var(--accent)] sm:h-10 sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="req-email" className="mb-1.5 block text-xs font-medium text-[var(--faint)]">
                      BIMstream Inc email
                    </label>
                    <input
                      id="req-email"
                      type="email"
                      value={reqEmail}
                      onChange={(e) => setReqEmail(e.target.value)}
                      autoComplete="email"
                      placeholder="you@bimstream.com"
                      maxLength={120}
                      className="h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 text-base outline-none transition-colors focus:border-[var(--accent)] sm:h-10 sm:text-sm"
                    />
                  </div>
                  {/* Hidden from people; automated form fillers fill it in. */}
                  <input
                    type="text"
                    name="website"
                    value={reqTrap}
                    onChange={(e) => setReqTrap(e.target.value)}
                    tabIndex={-1}
                    autoComplete="off"
                    aria-hidden="true"
                    className="absolute left-[-9999px] h-px w-px opacity-0"
                  />
                  {reqError && (
                    <div className="rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-3 py-2 text-sm text-[var(--red)]">
                      {reqError}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={reqBusy}
                    className="h-10 w-full rounded-lg bg-[var(--accent)] text-sm font-medium text-[#0B1017] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    {reqBusy ? "Sending…" : "Send request"}
                  </button>
                </form>
              )}
              <button
                type="button"
                onClick={() => {
                  setMode("signin");
                  setReqError("");
                }}
                className="mt-6 text-sm text-[var(--muted)] underline underline-offset-2 hover:text-[var(--text)]"
              >
                Back to sign in
              </button>
            </>
          ) : (
          <>
          <h2 className="text-2xl font-semibold tracking-tight">Welcome back</h2>
          <p className="mt-1.5 text-sm text-[var(--muted)]">
            Sign in to continue.
          </p>

          <form
            className="mt-8 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!loading) handleLogin();
            }}
          >
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--faint)]">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@bimstream.com"
                className="h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 text-base outline-none transition-colors focus:border-[var(--accent)] sm:h-10 sm:text-sm"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--faint)]">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 text-base outline-none transition-colors focus:border-[var(--accent)] sm:h-10 sm:text-sm"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--muted)]">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              Keep me signed in
            </label>

            {error && (
              <div className="rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-3 py-2 text-sm text-[var(--red)]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="h-10 w-full rounded-lg bg-[var(--accent)] text-sm font-medium text-[#0B1017] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {loading ? "Signing in…" : "Sign in"}
            </button>
          </form>
          <p className="mt-6 text-sm text-[var(--muted)]">
            New here?{" "}
            <button
              type="button"
              onClick={() => {
                setMode("request");
                setReqDone("");
                setReqError("");
                if (!reqEmail && /@bimstream\.com$/i.test(email.trim())) setReqEmail(email.trim());
              }}
              className="text-[var(--text)] underline underline-offset-2 hover:text-[var(--accent)]"
            >
              Request access
            </button>
          </p>
          </>
          )}
        </div>
      </div>
    </main>
  );
}
