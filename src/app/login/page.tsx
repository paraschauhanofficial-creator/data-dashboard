"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase-client";

export default function LoginPage() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [rememberMe, setRememberMe] = useState(true);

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

    // Only accounts an admin created and left switched on may continue.
    if (!profile || profile.is_active !== true) {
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
        </div>
      </div>
    </main>
  );
}
