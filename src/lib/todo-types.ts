// The To-do page's data, as /api/todo gives it to the page.
// One list for the whole team: a tick or a task is seen by everyone, with who
// did it and when.

export type CheckKey = "data" | "navvis" | "revit" | "teams";

export const CHECKS: { key: CheckKey; label: string; short: string; how: string }[] = [
  {
    key: "data",
    label: "Data downloaded",
    short: "Data",
    how: "Done when the project is in production in Tijori and IVION has nothing of it still uploading or processing.",
  },
  {
    key: "navvis",
    label: "NavVis aligned",
    short: "NavVis",
    how: "From SyncHub's IVION read: done when every dataset has been processed and put in a bundle (loaded or unloaded since). With no IVION site linked, done once the project is past Awaiting Data.",
  },
  {
    key: "revit",
    label: "Revit aligned",
    short: "Revit",
    how: "From Tijori: done once the project is past Awaiting Data (In Production, Production Done, Delivered). Can still be ticked by hand.",
  },
  {
    key: "teams",
    label: "Team created",
    short: "Teams",
    how: "Done when the project's team (or its channel, for a sub-project) exists in Teams.",
  },
];

export type Check = {
  state: "done" | "open";
  // Why it is open (or what made it done), in plain words.
  why: string;
  // Done by the dashboard's own reading (true) or ticked by a person (false).
  auto: boolean;
  by?: string; // who ticked it by hand
  at?: string; // when (ISO)
};

export type ProjectTodo = {
  no: string; // "769" or "769-22"
  parent?: string; // the main project's number, for a sub-project
  name: string;
  client?: string;
  status?: string; // Tijori production status
  target?: string; // Tijori target date (ISO yyyy-mm-dd)
  checks: Record<CheckKey, Check>;
  done: boolean; // every check done (struck through)
};

export type DeliveryTodo = {
  no: string;
  name: string;
  client?: string;
  status?: string;
  pm?: string;
  target: string; // ISO date
  daysLeft: number; // negative = overdue
  ready: number; // checks done, of 4
  delivered?: { by: string; at: string }; // ticked here
};

export type IvionTodo = {
  id: string;
  at: string; // ISO
  site: string;
  project?: string; // "769-22 MA13 - Boston South End"
  text: string; // "3 datasets processed"
  detail?: string; // dataset names
  seen?: { by: string; at: string };
};

export type Repeat = "none" | "daily" | "weekdays" | "weekly";

export type TaskComment = { id: string; by: string; at: string; text: string };

export type TaskTodo = {
  id: string;
  comments?: TaskComment[]; // the team's notes on the task, oldest first
  text: string;
  repeat: Repeat;
  due?: string; // ISO date
  createdBy: string;
  createdAt: string;
  done?: { by: string; at: string }; // for a repeating task: done this time round
};

export type TodoData = {
  updatedAt: string;
  projects: ProjectTodo[];
  deliveries: DeliveryTodo[];
  ivion: IvionTodo[];
  tasks: TaskTodo[];
};
