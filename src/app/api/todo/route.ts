import { NextResponse } from "next/server";
import { publishAfter } from "@/lib/snapshots";
import { adminSupabase, authorize } from "@/lib/synchub-store";
import { buildTodo, changeTodo } from "@/lib/todo";
import { dropPipelineCache } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
// The saved results are rebuilt after the reply (lib/snapshots.ts): give it time.
export const maxDuration = 300;

// The To-do page: signed-in team members (with two-factor) only.
async function who(req: Request) {
  const auth = await authorize(req);
  if (!auth.ok || auth.via !== "user") return { error: NextResponse.json({ error: "Not signed in" }, { status: auth.status ?? 401 }) };
  const { data } = await adminSupabase.from("profiles").select("full_name, email").eq("id", auth.userId!).single();
  return { name: data?.full_name || data?.email || "Someone" };
}

export async function GET(req: Request) {
  const w = await who(req);
  if (w.error) return w.error;
  try {
    return NextResponse.json(await buildTodo());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not build the to-do list" }, { status: 500 });
  }
}

// { action: "check", no, key, done } | { action: "delivered", no, done } | { action: "seen", id, done }
// { action: "task-add", text, repeat, due } | { action: "task-done", id, done } | { action: "task-delete", id }
export async function POST(req: Request) {
  const w = await who(req);
  if (w.error) return w.error;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const r = await changeTodo(body, w.name!);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  dropPipelineCache(); // a tick can move a project to another stage
  publishAfter("todo");
  return NextResponse.json({ ok: true });
}
