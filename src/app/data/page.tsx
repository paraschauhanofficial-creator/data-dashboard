"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { PageShell, PageLoading } from "@/components/ui/Page";
import DataOverview from "@/components/data/DataOverview";
import AccBackup from "@/components/data/AccBackup";
import AccUploadHost from "@/components/data/AccUploadHost";
import SubTabs from "@/components/ui/SubTabs";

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
    <PageShell title="Data" subtitle="What IVION has against what is on the project drives, each project's Revit check, and the backup to ACC.">
      <Suspense>
        <DataTabs />
      </Suspense>
    </PageShell>
  );
}

// Projects (drives against IVION, Revit) and ACC backup.
function DataTabs() {
  const tab = useSearchParams().get("tab") === "acc" ? "acc" : "projects";
  return (
    <>
      <SubTabs
        label="Data"
        active={tab}
        tabs={[
          { id: "projects", label: "Projects", href: "/data" },
          { id: "acc", label: "ACC backup", href: "/data?tab=acc" },
        ]}
      />
      <AccUploadHost />
      {tab === "acc" ? <AccBackup /> : <DataOverview />}
    </>
  );
}
