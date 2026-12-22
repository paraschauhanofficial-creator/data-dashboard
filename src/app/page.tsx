"use client";

import { useSnapshot } from "@/lib/use-snapshot";
import { Overview, type Summary } from "@/components/dashboard/Overview";
import { PageShell, PageLoading } from "@/components/ui/Page";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";

// The Dashboard: one summary of Tijori, Teams and IVION. Every number links to
// the page (and filter) that shows the projects behind it. Projects come from
// Tijori through SyncHub, so there is no manual "Add project" here.
export default function Home() {
  const router = useRouter();
  const [authLoading, setAuthLoading] = useState(true);
  // The saved summary, straight from Supabase; updated live (lib/use-snapshot.ts).
  const { data: sum } = useSnapshot<Summary>("dashboard", "/api/dashboard");

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) router.push("/login");
      else setAuthLoading(false);
    });
  }, [router]);

  if (authLoading) return <PageLoading />;

  return (
    <PageShell title="Dashboard" subtitle="Live view of Tijori, Teams and IVION. Click any number to see the projects behind it.">
      <Overview sum={sum} />
    </PageShell>
  );
}
