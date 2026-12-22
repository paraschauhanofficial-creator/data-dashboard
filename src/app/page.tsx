"use client";

import { authFetch } from "@/lib/auth-fetch";
import { Overview, type Summary } from "@/components/dashboard/Overview";
import { PageShell, PageLoading } from "@/components/ui/Page";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { everyWhileVisible } from "@/lib/every-while-visible";

// The Dashboard: one summary of Tijori, Teams and IVION. Every number links to
// the page (and filter) that shows the projects behind it. Projects come from
// Tijori through SyncHub, so there is no manual "Add project" here.
export default function Home() {
  const router = useRouter();
  const [authLoading, setAuthLoading] = useState(true);
  const [sum, setSum] = useState<Summary | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) router.push("/login");
      else setAuthLoading(false);
    });
  }, [router]);

  // Loaded when the page opens or is shown again.
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const res = await authFetch("/api/dashboard").catch(() => null);
      if (res && res.ok && alive) setSum(await res.json());
    };
    load();
    const stop = everyWhileVisible(load, 0);
    return () => {
      alive = false;
      stop();
    };
  }, []);

  if (authLoading) return <PageLoading />;

  return (
    <PageShell title="Dashboard" subtitle="Live view of Tijori, Teams and IVION. Click any number to see the projects behind it.">
      <Overview sum={sum} />
    </PageShell>
  );
}
