/*
 * fake-app-server.ts — an in-memory `codex app-server` for the Codex chat tests: it answers the handshake and the
 * reads, and a test speaks the events. Every line the chat writes is checked against the schema. Test-only.
 */
import { fakeSpawn, type FakeChatChild } from "../../chat-fake-child.js";
import type { ChatSpawnFn } from "../../chat-process.js";
import { problem, sample, SCHEMA } from "./schema.js";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- wire lines in assertions

export interface FakeOptions {
  /** Answer the handshake's thread request with this error. */
  refuse?: string;
  /** What the thread's answer says instead of what was asked. */
  effective?: Json;
  /** The turns `thread/read` answers with. */
  turns?: Json[];
}

export function fakeAppServer(options: FakeOptions = {}) {
  const fake = fakeSpawn();
  const problems: string[] = [];
  const asked = new Map<unknown, string>();
  const check = (node: Json | undefined, value: unknown, what: string) => {
    const p = node ? problem(node, value) : "unknown method";
    if (p) problems.push(`${what}: ${p}`);
  };
  const thread = (id: string, turns: Json[] = []) => ({ thread: sample(SCHEMA.definitions.Thread, { id, turns }) });
  const answer = (child: FakeChatChild, m: Json) => {
    if (m.method === undefined) return m.error ? undefined : check(SCHEMA.replies[asked.get(m.id) ?? ""], m.result, `reply to ${asked.get(m.id)}`) as void;
    check(SCHEMA.client[m.method], m.params ?? {}, m.method);
    const reply = (result: unknown) => child.line({ id: m.id, result });
    if (m.method === "initialize") reply({ userAgent: "fake", codexHome: "/h", platformFamily: "unix", platformOs: "linux" });
    else if (m.method === "thread/start" || m.method === "thread/resume") {
      if (options.refuse) child.line({ id: m.id, error: { code: -32000, message: options.refuse } });
      else reply(sample(SCHEMA.answers[m.method], { ...thread(m.params.threadId ?? "thr-1"), approvalPolicy: "untrusted", approvalsReviewer: "user", sandbox: { type: "readOnly", networkAccess: false }, ...options.effective }));
    } else if (m.method === "thread/read" && options.refuse) child.line({ id: m.id, error: { code: -32000, message: options.refuse } });
    else if (m.method === "thread/read") reply(thread(m.params.threadId, options.turns ?? []));
  };
  const spawn: ChatSpawnFn = (file, argv, opts) => {
    const child = fake.spawn(file, argv, opts) as unknown as FakeChatChild;
    const push = child.written.push.bind(child.written);
    child.written.push = (...lines: string[]) => {
      const n = push(...lines);
      for (const l of lines) setImmediate(() => answer(child, JSON.parse(l) as Json));
      return n;
    };
    return child as never;
  };
  const child = () => fake.children.at(-1)!;
  const turn = (over: Json) => sample(SCHEMA.definitions.Turn, { id: "turn-a", items: [], status: "inProgress", ...over });
  const item = (over: Json) => sample(SCHEMA.definitions.ThreadItem, over);
  /** Speak one notification, checked like the chat's own lines. */
  const notify = async (method: string, over: Json) => {
    const params = sample(SCHEMA.notifications[method], { threadId: "thr-1", ...(method.startsWith("turn/") ? {} : { turnId: "turn-a" }), ...over });
    check(SCHEMA.notifications[method], params, `notification ${method}`);
    child().line({ method, params });
    await settle();
  };
  const request = async (id: string, method: string, over: Json) => {
    const params = SCHEMA.serverRequests[method] ? sample(SCHEMA.serverRequests[method], { threadId: "thr-1", turnId: "turn-a", ...over }) : over;
    asked.set(id, method);
    child().line({ id, method, params });
    await settle();
  };
  return { spawn, fake, problems, child, notify, request, turn, item, sent: () => child().sentAll as Json[] };
}

export const settle = (ms = 15) => new Promise((r) => setTimeout(r, ms));
