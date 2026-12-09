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

// Teams refuses very long messages (about 28 KB of formatted text). Each
// post stays well under that, leaving room for the tags Teams adds; a longer
// report is split into numbered posts so every project is included.
const HTML_BUDGET = 20000;
const TAG_ALLOWANCE = 300; // what one real tag adds to the message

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
    `<p>Hi all, the time trackers below are incomplete as of <strong>${esc(fmtDate(now))} IST</strong>. ` +
    `Please fill in the missing man-hours and Area SF.</p>` +
    `<p><strong>Report:</strong> ${todo.length} of ${rows.length} project${rows.length === 1 ? "" : "s"} need updates` +
    (filters.length ? `. <strong>Filters:</strong> ${esc(filters.map(([k, v]) => `${k}: ${v}`).join("; "))}` : "") +
    `</p>`;
  const head =
    `<figure class="table"><table><thead><tr>` +
    ["Proj #", "Project", "Arch manager", "MEP manager", "QC", "Area SF", "Incomplete"].map((h) => `<th>${h}</th>`).join("") +
    `</tr></thead><tbody>`;
  const tail = `</tbody></table></figure>`;
  const footer =
    `<p><strong>How to confirm:</strong> when a project's missing entries are filled in, reply in this thread with the ` +
    `project number and name, for example "517-1 Sumner Tunnel Vent Buildings – done". ` +
    `If something does not apply to a project, reply in this thread with the project and what does not apply.</p>`;

  if (!todo.length) {
    return {
      posts: [{ title: baseTitle, html: intro + `<p>All trackers in this report are complete.</p>`, tags: [] }],
      projects: 0,
    };
  }

  // Split the projects into posts that fit; in each post a person is tagged
  // the first time they appear (one tag is one notification) and written in
  // bold after that.
  type Draft = { body: string; tags: TeamsTag[]; tagged: Set<string> };
  const drafts: Draft[] = [];
  let cur: Draft = { body: "", tags: [], tagged: new Set() };
  let n = 0;

  const cellFor = (d: Draft, v: string | undefined, teamKnown: boolean, newTags: TeamsTag[], newNames: Set<string>) => {
    const people = splitPeople(v);
    if (!people.length) return esc(v || (teamKnown ? "Not assigned" : "–"));
    return people
      .map((name) => {
        const key = name.toLowerCase();
        if (d.tagged.has(key) || newNames.has(key)) return `<strong>@${esc(name)}</strong>`;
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
      const no = r.tracker?.path
        ? `<a href="${esc(safeUrl(r.tracker.path) + "?web=1")}">${esc(r.no)}</a>`
        : esc(r.no);
      const project = [r.client, r.name].filter(Boolean).join(" – ");
      const row =
        `<tr><td>${no}</td><td>${esc(project)}</td>` +
        `<td>${cellFor(cur, r.team.arch, r.teamKnown, newTags, newNames)}</td>` +
        `<td>${cellFor(cur, r.team.mep, r.teamKnown, newTags, newNames)}</td>` +
        `<td>${cellFor(cur, r.team.qc, r.teamKnown, newTags, newNames)}</td>` +
        `<td>${r.tracker?.areaSf ? r.tracker.areaSf.toLocaleString("en-US") : "Missing"}</td>` +
        `<td>${esc(missingShort(r))}</td></tr>`;
      const size = (d: Draft, extraBody: string, extraTags: number) =>
        intro.length + head.length + tail.length + footer.length + 200 +
        d.body.length + extraBody.length + (d.tags.length + extraTags) * TAG_ALLOWANCE;
      if (cur.body && size(cur, row, newTags.length) > HTML_BUDGET && attempt === 0) {
        // Full: start the next post and build this row again for it (people
        // already tagged in the earlier post are tagged again in the new one).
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

  const total = drafts.length;
  const posts = drafts.map((d, i) => ({
    title: total > 1 ? `${baseTitle} (${i + 1}/${total})` : baseTitle,
    html: (i === 0 ? intro : `<p>Continued: part ${i + 1} of ${total}.</p>`) + head + d.body + tail + footer,
    tags: d.tags,
  }));
  return { posts, projects: todo.length };
}
