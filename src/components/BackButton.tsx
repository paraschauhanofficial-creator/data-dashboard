"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

export default function BackButton() {
  const router = useRouter();

  return (
    <button
      onClick={() => router.back()}
      className="mb-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 text-sm text-[var(--muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
    >
      <ArrowLeft size={15} />
      Back
    </button>
  );
}
