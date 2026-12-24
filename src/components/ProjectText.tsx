"use client";

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { getSnapshot } from "@/lib/use-snapshot";
import type { BoardData } from "@/lib/board-types";

// Text with its project numbers as links to the project page: "P-804",
// "P804" always; a bare "804" or "769-36" only when it is a project on the
// Production Tracker (so dates and counts are left alone).

let known: Promise<Set<string>> | null = null;
function knownProjects() {
  known ||= getSnapshot<BoardData>("board", "/api/board")
    .then((b) => new Set((b?.rows || []).flatMap((r) => [r.no, ...r.subs.map((s) => s.no)])))
    .catch(() => new Set<string>());
  return known;
}

const NUM = /\b(P\s*-?\s*)?(\d{3,4}(?:-\d{1,3})?)\b/gi;

export default function ProjectText({ text }: { text: string }) {
  const [nos, setNos] = useState<Set<string> | null>(null);
  useEffect(() => {
    let live = true;
    knownProjects().then((s) => live && setNos(s));
    return () => {
      live = false;
    };
  }, []);
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(NUM)) {
    const [all, p, no] = m;
    const at = m.index ?? 0;
    if (!p && !nos?.has(no)) continue;
    parts.push(text.slice(last, at));
    parts.push(
      <Link key={at} href={`/project/${encodeURIComponent(no)}`} className="text-[var(--accent)] hover:underline">
        {all}
      </Link>
    );
    last = at + all.length;
  }
  parts.push(text.slice(last));
  return (
    <>
      {parts.map((x, i) => (
        <Fragment key={i}>{x}</Fragment>
      ))}
    </>
  );
}
