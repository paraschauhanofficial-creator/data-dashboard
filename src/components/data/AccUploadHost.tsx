"use client";

import { useEffect, useState } from "react";
import { folderAccess, savedFolders } from "@/lib/drive-scan";
import { e57Access, e57Folder } from "@/lib/e57-folder";

// ?accUpload=1: opened by SyncHub in a background tab for the ACC backup.
// SyncHub asks for a file (where it is on the drives or in the E57 folder);
// this page reads it from the folders you allowed in this browser (READ ONLY)
// and hands it to SyncHub, which drops it into ACC. Nothing is sent to the
// dashboard's server, and nothing on the drives is changed.

type Want = { src: "T:" | "E57"; where: string; p: string; n: string; s: number };
type Dir = { name: string; getDirectoryHandle(n: string): Promise<Dir>; getFileHandle(n: string): Promise<{ getFile(): Promise<File> }> };

type Entry = { kind: "file" | "directory"; name: string };
async function down(dir: Dir, path: string): Promise<Dir> {
  let d = dir;
  for (const seg of path.split("/").filter(Boolean)) d = await d.getDirectoryHandle(seg);
  return d;
}
// A folder by name, as the drive read finds it ("05-Incoming", "PC Data"; any
// case, spaces, dashes or underscores).
async function child(dir: Dir, name: string): Promise<Dir | null> {
  const want = name.toLowerCase().replace(/[\s_-]+/g, "");
  for await (const e of (dir as unknown as { values(): AsyncIterable<Entry> }).values())
    if (e.kind === "directory" && e.name.toLowerCase().replace(/[\s_-]+/g, "") === want) return dir.getDirectoryHandle(e.name);
  return null;
}

async function findFile(w: Want): Promise<File> {
  if (w.src === "E57") {
    const h = await e57Folder();
    if (!h || (await e57Access(h, false)) !== "granted") throw new Error("The E57 folder is not allowed in this browser");
    const dir = await down(h as unknown as Dir, w.p);
    return (await dir.getFileHandle(w.n)).getFile();
  }
  // "<drive label>:<project folder>", e.g. "T::2605BS_666_JPMC Union Sq".
  const folders = (await savedFolders()).sort((a, b) => b.label.length - a.label.length);
  const f = folders.find((x) => w.where.startsWith(`${x.label}:`));
  if (!f) throw new Error(`The drive folder "${w.where.split(":")[0]}" is not added in this browser`);
  if ((await folderAccess(f.handle, false)) !== "granted") throw new Error(`The drive folder "${f.label}" is not allowed in this browser`);
  const project = await (f.handle as unknown as Dir).getDirectoryHandle(w.where.slice(f.label.length + 1));
  // The drive read lists files under the project's 05-Incoming\PC Data; a path
  // starting with "_" is from the project folder itself (no PC Data there).
  let base: Dir = project;
  let rel = w.p;
  if (rel === "_" || rel.startsWith("_/")) rel = rel.slice(1);
  else {
    const incoming = await child(project, "05-Incoming");
    const pc = incoming ? await child(incoming, "PC Data") : null;
    if (!pc) throw new Error(`No 05-Incoming\\PC Data in ${project.name}`);
    base = pc;
  }
  const dir = await down(base, rel);
  return (await dir.getFileHandle(w.n)).getFile();
}

export default function AccUploadHost() {
  const [n, setN] = useState(0);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("accUpload") !== "1") return;
    const t = setTimeout(() => setOn(true), 0);
    const reply = (msg: Record<string, unknown>) => window.postMessage({ source: "bimstream-dashboard", ...msg }, window.location.origin);
    const onMsg = async (e: MessageEvent) => {
      if (e.source !== window || e.data?.source !== "synchub" || e.data?.type !== "want-file") return;
      const id = String(e.data.id || "");
      const w = e.data.file as Want;
      try {
        const file = await findFile(w);
        if (w.s && Math.abs(file.size - w.s) > 1024 * 1024) throw new Error(`"${w.n}" changed on the drive since it was read (size differs)`);
        reply({ type: "synchub-file", id, file });
        setN((x) => x + 1);
      } catch (err) {
        reply({ type: "synchub-file", id, error: err instanceof Error ? err.message : "Could not read the file" });
      }
    };
    window.addEventListener("message", onMsg);
    // Ready: say whether this browser can read the drive folders at all.
    (async () => {
      const folders = await savedFolders();
      let ok = false;
      for (const f of folders) if ((await folderAccess(f.handle, false)) === "granted") ok = true;
      reply({ type: "acc-upload-ready", ok });
    })();
    return () => {
      clearTimeout(t);
      window.removeEventListener("message", onMsg);
    };
  }, []);
  if (!on) return null;
  return (
    <p className="mb-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[12.5px] text-[var(--muted)]">
      SyncHub is using this tab for the ACC backup ({n} {n === 1 ? "file" : "files"} handed over). It closes by itself.
    </p>
  );
}
