/*
 * Drift guard (FR-01.86 unit 4, R-16a): the server's "this task is shown as a chat" and the client's `taskUsesChat` agree on a
 * table of cases. The client file is read as text and its two functions are evaluated, so the two cannot drift silently.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { chatIneligibility } from "../chat/chat-checks.js";
import { launchFactsOf } from "../chat/chat-facts.js";
import { taskCanRunAsChat, taskShownAsChat } from "../chat/task-view.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const clientSource = readFileSync(resolve(ROOT, "client/src/lib/taskViewMode.ts"), "utf-8");

/** Evaluates `taskCanRunAsChat` and `taskUsesChat` of the client file (types stripped by hand: they are the only TS in those two). */
function clientFunctions(): { canRun: (t: object) => boolean; usesChat: (s: string | undefined, t: object) => boolean } {
  const grab = (name: string) => {
    const m = new RegExp(`export function ${name}\\([^)]*\\)[^{]*\\{[\\s\\S]*?\\n\\}`).exec(clientSource);
    if (!m) throw new Error(`${name} not found in the client file`);
    return m[0].replace(/export function (\w+)\(([^)]*)\)[^{]*\{/, (_x, n: string, args: string) => `function ${n}(${args.replace(/:\s*[^,)]+/g, "")}) {`);
  };
  // eslint-disable-next-line no-new-func
  return new Function(`${grab("taskCanRunAsChat")}\n${grab("taskUsesChat")}\nreturn { canRun: taskCanRunAsChat, usesChat: taskUsesChat };`)() as never;
}

const CASES: Array<[string, string | undefined, object]> = [
  ["plain task, chat", "chat", {}],
  ["plain task, terminal", "terminal", {}],
  ["plain task, no setting", undefined, {}],
  ["switched to the terminal", "chat", { view: "terminal" }],
  ["codex", "chat", { runtime: "codex" }],
  ["codextender", "chat", { runtime: "codex", codexIntegrationMode: "codextender" }],
  ["claude runtime", "chat", { runtime: "claude" }],
  ["claimed by an assistant", "chat", { claimedBy: "planner" }],
  ["lead task", "chat", { leadTaskKind: "run" }],
  ["assistant session", "chat", { assistantSession: {} }],
  ["claim token only", "chat", { claimToken: "x" }],
  ["empty claim token", "chat", { claimToken: "" }],
  ["terminal + switched", "terminal", { view: "terminal" }],
];

// @covers FR-01.86
describe("shown-as-chat: server and client agree", () => {
  const client = clientFunctions();
  for (const [name, setting, task] of CASES) {
    // @covers FR-01.86
    it(name, () => {
      expect(taskShownAsChat(setting as never, task as never)).toBe(client.usesChat(setting, task));
      expect(taskCanRunAsChat(task)).toBe(client.canRun(task));
    });
  }
});

// @covers FR-01.86
describe("a task the chat engine refuses for a static reason is never shown as a chat (the pty gate cannot strand it)", () => {
  // The classifier as it answers once Leadwright's state is readable: any marked task is an assistant's.
  const classify = (t: { claimedBy?: unknown; leadTaskKind?: unknown; assistantSession?: unknown }) =>
    t.claimedBy !== undefined || t.leadTaskKind !== undefined || t.assistantSession !== undefined ? ({ kind: "assistant", assistant: null } as const) : ({ kind: "not_assistant" } as const);
  const STATIC: Array<[string, object]> = [
    ["claim token", { claimToken: "x" }],
    ["codextender", { runtime: "codex", codexIntegrationMode: "codextender" }],
    ["claimedBy", { claimedBy: "a" }],
    ["leadTaskKind", { leadTaskKind: "k" }],
    ["assistantSession", { assistantSession: {} }],
  ];
  for (const [name, task] of STATIC) {
    // @covers FR-01.86
    it(name, () => {
      expect(chatIneligibility(task as never, classify as never)).not.toBeNull();
      expect(taskShownAsChat("chat", task as never)).toBe(false);
    });
  }
});

// @covers FR-01.86
describe("one eligibility rule (R-19a): a marked task is not a chat for the page, the gate, the launch facts and the start check", () => {
  // Leadwright's state is absent, or names no such assistant: the classifier says "not an assistant" for a marked task.
  const classifyNotAssistant = () => ({ kind: "not_assistant" }) as const;
  const ROWS: Array<[string, object]> = [
    ["claimedBy, Leadwright state absent", { claimedBy: "gone-assistant" }],
    ["claimedBy naming no existing assistant", { claimedBy: "nobody" }],
    ["leadTaskKind only", { leadTaskKind: "triage" }],
    ["assistantSession only", { assistantSession: { startedAt: "x" } }],
    ["claimToken only", { claimToken: "t" }],
  ];
  for (const [name, task] of ROWS) {
    // @covers FR-01.86
    it(name, async () => {
      const facts = await launchFactsOf({ classifyAssistant: classifyNotAssistant, pty: { has: () => false, stoppingSince: () => null } } as never, async () => "chat")(task as never);
      expect(taskShownAsChat("chat", task as never)).toBe(false); // the pty create gate and the page
      expect(facts.ineligible).toBe(true); // the launch facts (chatIsCandidate)
      expect(chatIneligibility(task as never, classifyNotAssistant as never)).not.toBeNull(); // the chat start check
    });
  }
});
