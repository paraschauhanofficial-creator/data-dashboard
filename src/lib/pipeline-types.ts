// The Pipeline page's stages and data (shared by the page and the server).

export type StageKey = "awaiting" | "processing" | "bundling" | "revit" | "delivery" | "delivered";

export const STAGES: { key: StageKey; label: string; hint: string; limit: number; need: number }[] = [
  // limit: days in the stage before it counts as stuck; need: rough days the stage takes.
  { key: "awaiting", label: "Awaiting data", hint: "Not in production yet in Tijori", limit: 7, need: 1 },
  { key: "processing", label: "Processing in IVION", hint: "Uploading, waiting or processing in IVION", limit: 2, need: 2 },
  { key: "bundling", label: "NavVis alignment", hint: "Processed, not yet published and in the bundle", limit: 2, need: 1 },
  { key: "revit", label: "Revit alignment", hint: "NavVis aligned; waiting for the alignment team", limit: 5, need: 3 },
  { key: "delivery", label: "Ready to deliver", hint: "All aligned; not delivered yet", limit: 3, need: 1 },
  { key: "delivered", label: "Delivered", hint: "Delivered in Tijori (last 14 days) or ticked on the To-do page", limit: 0, need: 0 },
];

export type Risk = { level: "overdue" | "risk" | "ok"; why: string };

export type PipelineItem = {
  no: string;
  parent?: string;
  name: string;
  client?: string;
  status?: string;
  stage: StageKey;
  why: string; // what holds it in this stage
  since: string; // ISO: when it entered this stage (as far as the dashboard knows)
  firstSeen: boolean; // true: "since" is when the dashboard first saw it, not the real start
  days: number;
  stuck: "no" | "long" | "very"; // over the stage's limit / over twice the limit
  target?: string;
  daysLeft?: number;
  risk?: Risk;
  teamsOpen?: string; // team or channel still missing (does not hold the stage)
};

export type PipelineData = { updatedAt: string; items: PipelineItem[] };
