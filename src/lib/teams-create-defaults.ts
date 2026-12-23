// How a new project team is set up in Teams: who is added by default, which
// channels are made, and who goes in each. The Create team panel starts from
// these and lets you untick anyone or add someone before creating.

export type Role = "owner" | "member";
export type TeamPerson = {
  name: string;
  email?: string; // when known, Teams is searched by email (exact match)
  role: Role;
  from?: string; // why they are in the list: "Default", "Tijori Arch manager", …
};
// tracker: the Time Tracker uploaded to the channel's Shared files and added
// as a tab, e.g. "Time Tracker 798.xlsx".
export type TeamChannel = { key: string; name: string; on: boolean; members: TeamPerson[]; tracker?: string };
export type TeamPlan = {
  no: string;
  teamName: string;
  kind: "single" | "parent" | "channel"; // channel: a sub-project's channel in its parent's team
  teamMembers: TeamPerson[];
  channels: TeamChannel[];
};

// Part 1 (creating the team from "Team Template") runs as the creator account;
// part 2 (channels and their members) as the main account.
export const CREATOR_ACCOUNT = "paras.chauhan1@bimstream.com";
export const MAIN_ACCOUNT = "paras.chauhan@bimstream.com";
export const TEMPLATE_TEAM = "Team Template";

// The blank Time Tracker (Vishal's 4 h already in PC Alignment; SyncHub puts
// the day the team is made in the first date column).
export const TRACKER_TEMPLATE = {
  host: "https://bimstream0-my.sharepoint.com",
  web: "/personal/paras_chauhan_bimstream_com",
  path: "/personal/paras_chauhan_bimstream_com/Documents/Time Tracker template.xlsx",
};
export const trackerName = (no: string) => `Time Tracker ${no}.xlsx`;

const P = (name: string, role: Role, email?: string): TeamPerson => ({ name, role, email, from: "Default" });

// Added in the "Add members" step right after the team is created.
export const TEAM_DEFAULTS: TeamPerson[] = [
  P("Jeffrey Garran", "owner", "jeffrey.garran@bimstream.com"),
  P("Himanshu Saini", "owner", "himanshu.saini@bimstream.com"),
  P("Paras Chauhan", "owner", "paras.chauhan@bimstream.com"),
  P("Adam Vandepeer", "member", "adam.vandepeer@bimstream.com"),
  P("Bhooman Gokha", "member"),
];

export const MANAGERS_DEFAULTS: TeamPerson[] = [
  P("Paras Chauhan", "owner", "paras.chauhan@bimstream.com"),
  P("Jeffrey Garran", "owner", "jeffrey.garran@bimstream.com"),
  P("Himanshu Saini", "owner", "himanshu.saini@bimstream.com"),
  P("Neha Sharma", "owner"),
  P("Maddirala Akhil", "member"),
  P("Abhishek Dadhich", "member"),
  P("Guy Holbrook", "member"),
  P("Satish Kumar Kadiri", "member"),
  P("Koteswara Rao Chengala", "member", "koteswara.ch@bimstream.com"),
  P("Swati Kaushal", "member"),
  P("Alex Pevzner", "member"),
  P("Jay Schiavo", "member"),
  P("Adam Vandepeer", "member", "adam.vandepeer@bimstream.com"),
  P("Jakob Frick", "member"),
];

export const MODELING_DEFAULTS: TeamPerson[] = [
  P("Paras Chauhan", "owner", "paras.chauhan@bimstream.com"),
  P("Maddirala Akhil", "owner"),
  P("Satish Kumar Kadiri", "owner"),
  P("Koteswara Rao Chengala", "owner", "koteswara.ch@bimstream.com"),
  P("Neha Sharma", "owner"),
  P("Himanshu Saini", "owner", "himanshu.saini@bimstream.com"),
  P("Vishal", "member", "vishal@bimstream.com"),
  P("Abhishek Dadhich", "member"),
  P("Hrithik Meghani", "member"),
  P("Swati Kaushal", "member"),
  P("Bhooman Gokha", "member"),
];

// The US field team, as in the Field Team channel of P-797.
export const FIELD_DEFAULTS: TeamPerson[] = [
  P("Paras Chauhan", "owner", "paras.chauhan@bimstream.com"),
  P("Jeffrey Garran", "owner", "jeffrey.garran@bimstream.com"),
  P("Himanshu Saini", "owner", "himanshu.saini@bimstream.com"),
  P("Will Strout", "member"),
  P("Guy Holbrook", "member"),
  P("Alex Pevzner", "member"),
  P("Jay Schiavo", "member"),
  P("Tucker Wheaton", "member", "tucker.wheaton@bimstream.com"),
  P("Adam Vandepeer", "member", "adam.vandepeer@bimstream.com"),
  P("Jakob Frick", "member"),
];

// The US team: never added to Modeling and QC (or other working channels).
export const US_PEOPLE = [
  "Jeffrey Garran",
  "Guy Holbrook",
  "Alex Pevzner",
  "Jay Schiavo",
  "Tucker Wheaton",
  "Adam Vandepeer",
  "Jakob Frick",
  "Will Strout",
];

export const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Team and channel names never end with a full stop ("Smith Inc." → "Smith Inc"):
// trailing dots (and spaces) are removed.
export const noEndDot = (s: string) => s.replace(/[.\s]+$/, "");

export function splitNames(v?: string): string[] {
  if (!v) return [];
  return v
    .split(/\s*(?:\/|,|&|\band\b)\s*/i)
    .map((x) => x.replace(/\(.*?\)/g, "").trim())
    .filter((x) => x && x !== "—" && !/^not assigned$/i.test(x));
}

// A short name from Tijori ("Koteswara") is the same person as a full name in
// the list ("Koteswara Rao Chengala") when every word starts a word of it.
export function samePerson(a: string, b: string) {
  const x = normName(a).split(" ");
  const y = normName(b).split(" ");
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  let j = 0;
  for (const w of short) {
    while (j < long.length && !long[j].startsWith(w)) j++;
    if (j >= long.length) return false;
    j++;
  }
  return true;
}

// One list per channel: no one twice (Owner wins over Member).
export function mergePeople(list: TeamPerson[]): TeamPerson[] {
  const out: TeamPerson[] = [];
  for (const p of list) {
    const i = out.findIndex((o) => samePerson(o.name, p.name));
    if (i < 0) out.push({ ...p });
    else {
      if (p.role === "owner") out[i].role = "owner";
      if (!out[i].email && p.email) out[i].email = p.email;
      if (p.name.length > out[i].name.length) out[i].name = p.name; // keep the full name
    }
  }
  return out;
}

const isUS = (name: string, pms: string[]) =>
  US_PEOPLE.some((u) => samePerson(u, name)) || pms.some((pm) => samePerson(pm, name));

type ProjectPeople = { arch?: string; mep?: string; qc?: string; pm?: string };
type Sub = { no: string; name?: string; team: ProjectPeople };

const tagged = (names: string[], role: Role, from: string): TeamPerson[] =>
  names.map((name) => ({ name, role, from }));

// The starting plan for a project.
export function defaultPlan(p: { no: string; name?: string; client?: string; team: ProjectPeople }, subs: Sub[]): TeamPlan {
  const kind: TeamPlan["kind"] = subs.length ? "parent" : "single";
  const pms = splitNames(p.team.pm);
  const arch = splitNames(p.team.arch);
  const mep = splitNames(p.team.mep);
  const qc = splitNames(p.team.qc);
  const noUS = (list: TeamPerson[]) => list.filter((x) => !isUS(x.name, pms));

  const managers = mergePeople([
    ...MANAGERS_DEFAULTS,
    ...tagged(pms, "member", "Tijori project manager (US)"),
    ...tagged(arch, "member", "Tijori Arch manager"),
    ...tagged(mep, "member", "Tijori MEP manager"),
  ]);
  const modeling = noUS(
    mergePeople([
      ...MODELING_DEFAULTS,
      ...tagged(arch, "owner", "Tijori Arch manager"),
      ...tagged(mep, "owner", "Tijori MEP manager"),
      ...tagged(qc, "owner", "Tijori QC"),
    ])
  );
  const field = mergePeople([...FIELD_DEFAULTS]);

  let channels: TeamChannel[];
  if (kind === "single") {
    channels = [
      { key: "managers", name: "Managers", on: true, members: managers },
      { key: "modeling", name: "Modeling and QC", on: true, members: modeling, tracker: trackerName(p.no) },
      { key: "field", name: "Field Team", on: false, members: field },
    ];
  } else {
    // Numbered so the fixed channels stay on top, then one per sub-project.
    channels = [
      { key: "field", name: "00. Field Team", on: false, members: field },
      { key: "managers", name: "01. Managers", on: true, members: managers },
      { key: "pc", name: "02. PC Alignment and Discussion", on: true, members: modeling },
      { key: "modeling", name: "03. Modeling and QC", on: false, members: modeling },
      ...subs.map((s) => {
        const sa = splitNames(s.team.arch);
        const sm = splitNames(s.team.mep);
        const sq = splitNames(s.team.qc);
        return {
          key: "sub:" + s.no,
          name: noEndDot(`${s.no} - ${s.name || ""}`.trim().replace(/\s+-\s*$/, "")),
          on: true,
          tracker: trackerName(s.no),
          members: noUS(
            mergePeople([
              ...MODELING_DEFAULTS,
              ...tagged(sa, "owner", "Tijori Arch manager"),
              ...tagged(sm, "owner", "Tijori MEP manager"),
              ...tagged(sq, "owner", "Tijori QC"),
            ])
          ),
        };
      }),
    ];
  }

  return {
    no: p.no,
    teamName: noEndDot(`P-${p.no}-${p.client ? `${p.client}- ` : ""}${p.name || ""}`.trim()),
    kind,
    teamMembers: mergePeople([...TEAM_DEFAULTS]),
    channels,
  };
}

// A sub-project added later: its private channel in the parent's team.
export function subChannelPlan(s: Sub & { teamName: string }): TeamPlan {
  const sa = splitNames(s.team.arch);
  const sm = splitNames(s.team.mep);
  const sq = splitNames(s.team.qc);
  return {
    no: s.no,
    teamName: s.teamName,
    kind: "channel",
    teamMembers: [],
    channels: [
      {
        key: "sub:" + s.no,
        name: noEndDot(`${s.no} - ${s.name || ""}`.trim().replace(/\s+-\s*$/, "")),
        on: true,
        tracker: trackerName(s.no),
        members: mergePeople([
          ...MODELING_DEFAULTS,
          ...tagged(sa, "owner", "Tijori Arch manager"),
          ...tagged(sm, "owner", "Tijori MEP manager"),
          ...tagged(sq, "owner", "Tijori QC"),
        ]).filter((x) => !US_PEOPLE.some((u) => samePerson(u, x.name))),
      },
    ],
  };
}

// What the Create team panel sends; also what SyncHub works through.
export type TeamJobView = {
  id: string;
  no: string;
  teamName: string;
  status: "create" | "creating" | "channels" | "adding" | "done" | "failed";
  createdAt: string;
  updatedAt: string;
  step?: string;
  result?: {
    added: string[];
    already: string[];
    notFound: string[];
    ambiguous: string[];
    failed: string[];
    error?: string;
  };
};

// ---------------------------------------------------------------------------
// Made by hand (the project is not in Tijori yet, or Tijori is behind).

// The project number in a team name: "P-803-Gensler- …" → "803", "P-769-21 …" → "769-21".
export function noFromTeamName(teamName: string): string | null {
  const m = /^\s*P\s*-?\s*(\d{3,4}(?:-\d{1,3}(?=\s*-|\s*$))?)/i.exec(teamName || "");
  return m ? m[1] : null;
}

// A new team by name: the usual team members and the usual channels
// (Managers, Modeling and QC, Field Team off), as SyncHub always does. When
// the project reaches Tijori, the team is linked by the P-number in its name.
export function manualTeamPlan(teamName: string): TeamPlan {
  const name = noEndDot(teamName.trim());
  const no = noFromTeamName(name) || `manual-${Date.now().toString(36)}`;
  const plan = defaultPlan({ no, team: {} }, []);
  return { ...plan, no, teamName: name, channels: plan.channels.map((c) => (c.key === "modeling" && !noFromTeamName(name) ? { ...c, tracker: undefined } : c)) };
}

// One channel added by hand to a team that exists. Its people follow the
// kind of channel: "managers" (Managers list, plus the project's PM, Arch and
// MEP managers) or "modeling" (Modeling and QC list, plus Arch, MEP and QC as
// owners; never the US team). No Time Tracker unless asked for.
export function manualChannelPlan(o: {
  teamName: string;
  channelName: string;
  type: "managers" | "modeling";
  no?: string;
  team?: ProjectPeople;
}): TeamPlan {
  const team = o.team || {};
  const pms = splitNames(team.pm);
  const arch = splitNames(team.arch);
  const mep = splitNames(team.mep);
  const qc = splitNames(team.qc);
  const members =
    o.type === "managers"
      ? mergePeople([
          ...MANAGERS_DEFAULTS,
          ...tagged(pms, "member", "Tijori project manager (US)"),
          ...tagged(arch, "member", "Tijori Arch manager"),
          ...tagged(mep, "member", "Tijori MEP manager"),
        ])
      : mergePeople([
          ...MODELING_DEFAULTS,
          ...tagged(arch, "owner", "Tijori Arch manager"),
          ...tagged(mep, "owner", "Tijori MEP manager"),
          ...tagged(qc, "owner", "Tijori QC"),
        ]).filter((x) => !isUS(x.name, pms));
  const no = o.no || noFromTeamName(o.teamName) || `manual-${Date.now().toString(36)}`;
  return {
    no,
    teamName: o.teamName,
    kind: "channel",
    teamMembers: [],
    channels: [{ key: "manual", name: noEndDot(o.channelName.trim()), on: true, members }],
  };
}
