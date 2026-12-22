"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  LogOut,
  Settings,
  ChevronDown,
  Plug,
  Sun,
  Moon,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { stopPush } from "@/lib/native-app";

type Props = {
  hideArchive?: boolean;
};

export default function HeaderActions({ hideArchive = false }: Props) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [userName, setUserName] = useState("");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getCurrentUser();
    setTheme(
      document.documentElement.classList.contains("light") ? "light" : "dark"
    );
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.classList.toggle("light", next === "light");
    try {
      localStorage.setItem("theme", next);
    } catch {}
    setTheme(next);
  }

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  async function getCurrentUser() {
    const { data } = await supabase.auth.getUser();
    if (!data.user) return;

    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", data.user.id)
      .single();

    const name =
      profile?.full_name?.split(" ")[0] ||
      data.user.email?.split("@")[0] ||
      "User";

    setUserName(name);
  }

  async function handleLogout() {
    try {
      await stopPush(); // the Android app: this phone stops getting alerts
      await supabase.auth.signOut();
      localStorage.clear();
      sessionStorage.clear();
      window.location.href = "/login";
    } catch (error) {
      console.error("Logout error:", error);
      window.location.href = "/login";
    }
  }

  const initial = (userName || "U").charAt(0).toUpperCase();

  return (
    <div className="flex items-center gap-2" ref={menuRef}>
      <div className="relative">
        <button
          onClick={() => setMenuOpen(!menuOpen)}
          className="flex h-9 items-center gap-2 rounded-lg border border-[var(--border)] pl-1.5 pr-2.5 text-[var(--muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent)]">
            {initial}
          </span>
          <span className="hidden text-sm xl:block">{userName}</span>
          <ChevronDown size={14} />
        </button>

        {menuOpen && (
          <div className="absolute right-0 top-11 z-50 w-48 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-xl shadow-black/40">
            <button
              onClick={toggleTheme}
              className="flex w-full items-center gap-2.5 border-b border-[var(--border)] px-4 py-3 text-sm text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
            >
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
              {theme === "dark" ? "Light mode" : "Dark mode"}
            </button>

            {!hideArchive && (
              <Link
                href="/archive"
                className="flex w-full items-center gap-2.5 border-b border-[var(--border)] px-4 py-3 text-sm text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
                onClick={() => setMenuOpen(false)}
              >
                <Archive size={15} />
                Archive
              </Link>
            )}

            <Link
              href="/synchub"
              className="flex w-full items-center gap-2.5 border-b border-[var(--border)] px-4 py-3 text-sm text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
              onClick={() => setMenuOpen(false)}
            >
              <Plug size={15} />
              SyncHub
            </Link>

            <Link
              href="/admin"
              className="flex w-full items-center gap-2.5 border-b border-[var(--border)] px-4 py-3 text-sm text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
              onClick={() => setMenuOpen(false)}
            >
              <Settings size={15} />
              Admin panel
            </Link>

            <button
              onClick={handleLogout}
              className="flex w-full items-center gap-2.5 px-4 py-3 text-sm text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
            >
              <LogOut size={15} />
              Sign out
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
