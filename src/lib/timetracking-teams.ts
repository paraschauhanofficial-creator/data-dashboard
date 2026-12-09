// Builds the "Time Tracker Alert" post for a Teams channel from the rows the
// Time Tracking page is showing. SyncHub types it into Teams through the
// user's own signed-in browser, so it is posted as that user.
import type { Row } from "@/lib/timetracking-incomplete";

export type TeamsPerson = {
  name: string; // as Tijori writes it; SyncHub looks it up in the @ picker
  text: string; // what follows the tag on that line
};

export type TeamsPost = {
  title: string;
  html: string; // intro, table and the "Action needed" heading
  people: TeamsPerson[]; // one tagged line each
  footerHtml: string;
  projects: number; // projects in the table
  omitted: number; // projects left out to stay under Teams' size limit
};

// Teams refuses very long messages (about 28 KB of formatted text).
const HTML_BUDGET = 21000;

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

// The missing items in a few words, for the table and the tagged lines.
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

function hoursShort(r: Row): string {
  const got = r.sheets.filter((s) => s.hours > 0).map((s) => `${SHORT[s.key]} ${Math.round(s.hours * 10) / 10}`);
  return got.length ? got.join(" / ") : "None";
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
  dashboardUrl,
  now = new Date(),
}: {
  rows: Row[];
  filters: [string, string][];
  dashboardUrl: string;
  now?: Date;
}): TeamsPost {
  const todo = rows.filter(needsAction);
  const day = now.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
  const title = `Time Tracker Alert: ${todo.length} project${todo.length === 1 ? "" : "s"} need${todo.length === 1 ? "s" : ""} updates (${day})`;

  const intro =
    `<p>Hi all, the time trackers below are incomplete as of <strong>${esc(fmtDate(now))} IST</strong>. ` +
    `Please fill in the missing man-hours and Area SF.</p>` +
    `<p><strong>Report:</strong> ${todo.length} of ${rows.length} project${rows.length === 1 ? "" : "s"} need updates` +
    (filters.length ? `. <strong>Filters:</strong> ${esc(filters.map(([k, v]) => `${k}: ${v}`).join("; "))}` : "") +
    `</p>`;

  const head =
    `<figure class="table"><table><thead><tr>` +
    ["Proj #", "Project", "Arch manager", "MEP manager", "QC", "Area SF", "Hours logged", "Incomplete"]
      .map((h) => `<th>${h}</th>`)
      .join("") +
    `</tr></thead><tbody>`;
  const tail = `</tbody></table></figure>`;

  const rowHtml = (r: Row) => {
    const no = r.tracker?.path
      ? `<a href="${esc(safeUrl(r.tracker.path) + "?web=1")}">${esc(r.no)}</a>`
      : esc(r.no);
    const project = [r.client, r.name].filter(Boolean).join(" – ");
    const cell = (v?: string) => esc(v || (r.teamKnown ? "Not assigned" : "–"));
    return (
      `<tr><td>${no}</td><td>${esc(project)}</td><td>${cell(r.team.arch)}</td><td>${cell(r.team.mep)}</td>` +
      `<td>${cell(r.team.qc)}</td><td>${r.tracker?.areaSf ? r.tracker.areaSf.toLocaleString("en-US") : "Missing"}</td>` +
      `<td>${esc(r.tracker ? hoursShort(r) : "–")}</td><td>${esc(missingShort(r))}</td></tr>`
    );
  };

  // Who has to act, with their projects.
  const byPerson = new Map<string, { name: string; roles: Set<string>; items: string[] }>();
  for (const r of todo) {
    const label = r.no;
    for (const [role, v] of [["Arch", r.team.arch], ["MEP", r.team.mep], ["QC", r.team.qc]] as const) {
      for (const n of splitPeople(v)) {
        const key = n.toLowerCase();
        const p = byPerson.get(key) || { name: n, roles: new Set<string>(), items: [] };
        p.roles.add(role);
        if (!p.items.includes(label)) p.items.push(label);
        byPerson.set(key, p);
      }
    }
  }
  const people: TeamsPerson[] = [...byPerson.values()]
    .map((p) => ({
      name: p.name,
      text: ` (${[...p.roles].join(", ")}): ${p.items.length} project${p.items.length === 1 ? "" : "s"}, ${p.items.join(", ")}`,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const footerHtml =
    `<p>&nbsp;</p><p><strong>How to confirm:</strong> when a project's missing entries are filled in, reply in this thread with the ` +
    `project number and name, for example "517-1 Sumner Tunnel Vent Buildings – done". ` +
    `If something does not apply to a project, reply in this thread with the project and what does not apply.</p>` +
    `<p>Full list with filters: <a href="${esc(dashboardUrl)}">Time Tracking dashboard</a></p>`;

  // Fit the table under Teams' size limit; anything left over is counted.
  const fixed =
    intro.length + head.length + tail.length + footerHtml.length + 200 +
    people.reduce((a, p) => a + p.name.length * 3 + p.text.length + 60, 0);
  let body = "";
  let shown = 0;
  for (const r of todo) {
    const h = rowHtml(r);
    if (fixed + body.length + h.length > HTML_BUDGET) break;
    body += h;
    shown++;
  }
  const omitted = todo.length - shown;
  const more = omitted
    ? `<p><em>${omitted} more project${omitted === 1 ? "" : "s"} did not fit in one post; see the dashboard for the full list.</em></p>`
    : "";

  const html =
    intro +
    (todo.length ? head + body + tail + more + `<p><strong>Action needed</strong></p>` : `<p>All trackers in this report are complete.</p>`);

  return { title, html, people: todo.length ? people : [], footerHtml, projects: shown, omitted };
}

