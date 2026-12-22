// Builds the "Time Tracker Alert" post(s) for a Teams channel from the rows
// the Time Tracking page is showing. SyncHub types them into Teams through the
// user's own signed-in browser, so they are posted as that user.
import type { Row } from "@/lib/timetracking-incomplete";

// A place in the table where SyncHub types a real @tag.
export type TeamsTag = {
  token: string; // placeholder text in the html, replaced by the tag
  name: string; // as Tijori writes it; SyncHub looks it up in the @ picker
};

export type TeamsPost = {
  title: string;
  html: string; // intro, table and how to confirm
  tags: TeamsTag[];
};

export type TeamsReport = {
  posts: TeamsPost[];
  projects: number;
};

// Teams refuses messages over about 28 KB; each post stays under this.
const HTML_BUDGET = 24000;
const TAG_ALLOWANCE = 150; // what one real tag adds, with room to spare

const SHORT: Record<string, string> = { pc: "PC", arch: "Arch", mep: "MEP", dwg: "DWG", pdf: "PDF", qc: "QC" };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Spaces and other characters in SharePoint paths, encoded once.
const safeUrl = (u: string) => {
  try {
    return encodeURI(decodeURI(u));
  } catch {
    return encodeURI(u);
  }
};

function needsAction(r: Row) {
  return r.evaluated && !r.pendingRead && !r.complete && r.issues.length > 0;
}

// The missing items in a few words.
function missingShort(r: Row): string {
  if (!r.tracker) return "No tracker file";
  if (r.issues.includes("Tracker could not be read")) return "Tracker could not be opened";
  const parts: string[] = [];
  if (!r.tracker.areaSf) parts.push("Area SF");
  const miss = r.sheets.filter((s) => s.state === "miss").map((s) => SHORT[s.key]);
  if (miss.length) parts.push(`${miss.join(", ")} entries`);
  for (const i of r.issues) {
    if (/entries missing|Area SF missing|Tracker missing/.test(i)) continue;
    parts.push(i);
  }
  return parts.join("; ") || "Check tracker";
}

// A manager is tagged only when their own sheets are missing entries:
// Arch manager for Architecture, DWG and PDF; MEP manager for MEP; QC for QC.
// PC Align is nobody's to tag.
const OWN: Record<"arch" | "mep" | "qc", string[]> = { arch: ["arch", "dwg", "pdf"], mep: ["mep"], qc: ["qc"] };
const missing = (r: Row, key: "arch" | "mep" | "qc") =>
  !!r.tracker && r.sheets.some((s) => OWN[key].includes(s.key) && s.state === "miss");

// "Junaid/Hamid", "Gurunadh Reddy, Adil Khan" → separate people.
export function splitPeople(v?: string): string[] {
  if (!v) return [];
  return v
    .split(/\s*(?:\/|,|&|\band\b)\s*/i)
    .map((x) => x.replace(/\(.*?\)/g, "").trim())
    .filter((x) => x && x !== "—" && !/^not assigned$/i.test(x));
}

const fmtDate = (d: Date) =>
  d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export function buildTeamsPost({
  rows,
  filters,
  now = new Date(),
}: {
  rows: Row[];
  filters: [string, string][];
  now?: Date;
}): TeamsReport {
  const todo = rows.filter(needsAction);
  const day = now.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
  const baseTitle = `Time Tracker Alert: ${todo.length} project${todo.length === 1 ? "" : "s"} need${todo.length === 1 ? "s" : ""} updates (${day})`;

  const intro =
    `<p>Hi all, these time trackers are incomplete as of <strong>${esc(fmtDate(now))} IST</strong>. ` +
    `Please fill in the missing man-hours and Area SF.</p>` +
    `<p><strong>Report:</strong> ${todo.length} of ${rows.length} project${rows.length === 1 ? "" : "s"}` +
    (filters.length ? `. <strong>Filters:</strong> ${esc(filters.map(([k, v]) => `${k}: ${v}`).join("; "))}` : "") +
    `</p>`;
  const head =
    `<figure class="table"><table><thead><tr>` +
    ["Proj #", "Project", "Arch manager", "MEP manager", "QC", "Incomplete"].map((h) => `<th>${h}</th>`).join("") +
    `</tr></thead><tbody>`;
  const tail = `</tbody></table></figure>`;
  const footer =
    `<p><strong>How to confirm:</strong> once a project is filled in, reply in this thread with its number and name ` +
    `(e.g. "517-1 Sumner Tunnel Vent Buildings – done"). If something does not apply to a project, reply here with ` +
    `the project and what does not apply.</p>`;

  if (!todo.length) {
    return {
      posts: [{ title: baseTitle, html: intro + `<p>All trackers in this report are complete.</p>`, tags: [] }],
      projects: 0,
    };
  }

  // How compact the table is. The post is built as fully as it fits in ONE
  // post: first with tracker links, then without links, then with long
  // project names shortened. Only if even that is too long (well over 100
  // projects) is it split into numbered posts.
  type Style = { links: boolean; nameMax: number };
  const STYLES: Style[] = [
    { links: true, nameMax: 999 },
    { links: false, nameMax: 999 },
    { links: false, nameMax: 45 },
  ];
  type Draft = { body: string; tags: TeamsTag[]; tagged: Set<string> };
  const fixed = intro.length + head.length + tail.length + footer.length + 200;
  const sizeOf = (d: Draft) => fixed + d.body.length + d.tags.length * TAG_ALLOWANCE;

  const build = (style: Style, split: boolean): Draft[] => {
    let n = 0;
    const drafts: Draft[] = [];
    let cur: Draft = { body: "", tags: [], tagged: new Set() };
    // In each post a person is tagged the first time they appear (one tag is
    // one notification); after that their name is plain text.
    const cellFor = (
      d: Draft,
      v: string | undefined,
      teamKnown: boolean,
      needed: boolean, // their sheet has missing entries: tag them
      newTags: TeamsTag[],
      newNames: Set<string>
    ) => {
      const people = splitPeople(v);
      if (!people.length) return esc(v || (teamKnown ? "Not assigned" : "–"));
      if (!needed) return esc(people.join(", "));
      return people
        .map((name) => {
          const key = name.toLowerCase();
          if (d.tagged.has(key) || newNames.has(key)) return esc(name);
          newNames.add(key);
          const token = `[[TAG${++n}]]`;
          newTags.push({ token, name });
          return token;
        })
        .join(", ");
    };
    for (const r of todo) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const newTags: TeamsTag[] = [];
        const newNames = new Set<string>();
        const no =
          style.links && r.tracker?.path
            ? `<a href="${esc(safeUrl(r.tracker.path) + "?web=1")}">${esc(r.no)}</a>`
            : esc(r.no);
        let project = [r.client, r.name].filter(Boolean).join(" – ");
        if (project.length > style.nameMax) project = project.slice(0, style.nameMax - 1).trimEnd() + "…";
        const row =
          `<tr><td>${no}</td><td>${esc(project)}</td>` +
          `<td>${cellFor(cur, r.team.arch, r.teamKnown, missing(r, "arch"), newTags, newNames)}</td>` +
          `<td>${cellFor(cur, r.team.mep, r.teamKnown, missing(r, "mep"), newTags, newNames)}</td>` +
          `<td>${cellFor(cur, r.team.qc, r.teamKnown, missing(r, "qc"), newTags, newNames)}</td>` +
          `<td>${esc(missingShort(r))}</td></tr>`;
        const next: Draft = { body: cur.body + row, tags: [...cur.tags, ...newTags], tagged: cur.tagged };
        if (split && cur.body && sizeOf(next) > HTML_BUDGET && attempt === 0) {
          // Full: start the next post and build this row again for it.
          drafts.push(cur);
          cur = { body: "", tags: [], tagged: new Set() };
          continue;
        }
        cur.body += row;
        cur.tags.push(...newTags);
        newNames.forEach((k) => cur.tagged.add(k));
        break;
      }
    }
    drafts.push(cur);
    return drafts;
  };

  let drafts: Draft[] | null = null;
  for (const style of STYLES) {
    const one = build(style, false);
    if (sizeOf(one[0]) <= HTML_BUDGET) {
      drafts = one;
      break;
    }
  }
  if (!drafts) drafts = build(STYLES[STYLES.length - 1], true);

  const total = drafts.length;
  const posts = drafts.map((d, i) => ({
    title: total > 1 ? `${baseTitle} (${i + 1}/${total})` : baseTitle,
    html: (i === 0 ? intro : `<p>Continued: part ${i + 1} of ${total}.</p>`) + head + d.body + tail + footer,
    tags: d.tags,
  }));
  return { posts, projects: todo.length };
}
