"use client";

import { useRouter } from "next/navigation";

export default function BackButton() {
  const router = useRouter();

  return (
    <button
      onClick={() => router.back()}
      className="mb-6 text-[var(--muted)] hover:text-[var(--accent)] transition-colors"
    >
      ← Back
    </button>
  );
}