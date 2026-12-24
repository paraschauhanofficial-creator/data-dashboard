"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { PageShell, PageLoading } from "@/components/ui/Page";
import DataOverview from "@/components/data/DataOverview";

// Data: each active project's data on the project drives against IVION, and
// its Revit check. (The old manual "Data entries" list is gone: projects come
// from Tijori.)
export default function DataPage() {
  const router = useRouter();
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) router.push("/login");
      else setAuthLoading(false);
    });
  }, [router]);

  if (authLoading) return <PageLoading />;
  return (
    <PageShell title="Data" subtitle="What IVION has against what is on the project drives, and each project's Revit check.">
      <Suspense>
        <DataOverview />
      </Suspense>
    </PageShell>
  );
}
