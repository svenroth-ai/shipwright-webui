/*
 * codex-approvals.test.ts — what Codex asks of the chat (FR-01.86): cards for a command, a file change and a
 * question; everything else is declined, never approved.
 */
import { describe, expect, it, vi } from "vitest";

import { current, setup } from "./setup.js";

vi.mock("../../chat-drivers.js", () => ({ driverFor: () => current.driver() }));

const COMMAND = "item/commandExecution/requestApproval";
const card = (t: ReturnType<typeof setup>) => t.session().items.findLast((i) => i.kind === "permission" || i.kind === "question")!;

describe("a command approval", () => {
  it.each([
    ["allow", false, "accept"],
    ["allow", true, "acceptForSession"],
    ["deny", false, "decline"],
  ] as const)("is the permission card; %s (remember %s) answers %s", async (decision, remember, answered) => { // @covers FR-01.86
    const t = setup();
    await t.running();
    const lines = t.server.sent().length;
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "rm x", cwd: "/w", reason: "cleanup" });
    expect(card(t)).toMatchObject({ kind: "permission", toolName: "Bash", input: { command: "rm x", description: "In: /w (outside the project)" }, description: "cleanup", state: "pending" });
    expect(t.server.sent()).toHaveLength(lines); // nothing is answered before the user decides
    await t.frame({ type: "permission", id: card(t).id, decision, remember });
    expect(t.server.sent().at(-1)).toEqual({ id: "q1", result: { decision: answered } });
    expect(t.server.problems).toEqual([]);
  });
});

describe("a file change approval", () => {
  it("names the files of the change", async () => { // @covers FR-01.86
    const t = setup();
    await t.running();
    await t.server.notify("item/started", { item: t.server.item({ type: "fileChange", id: "f1", status: "inProgress", changes: [{ path: "a.ts", kind: { type: "update" }, diff: "" }, { path: "b.ts", kind: { type: "add" }, diff: "" }] }) });
    await t.server.request("q2", "item/fileChange/requestApproval", { itemId: "f1" });
    expect(card(t)).toMatchObject({ kind: "permission", toolName: "Edit", input: { file_path: "edit a.ts\ncreate b.ts" } });
    await t.frame({ type: "permission", id: card(t).id, decision: "allow" });
    expect(t.server.sent().at(-1)).toEqual({ id: "q2", result: { decision: "accept" } });
    expect(t.server.problems).toEqual([]);
  });
});

describe("a question", () => {
  const question = (over: object) => ({ id: "k1", header: "Pick", question: "Which?", isOther: false, isSecret: false, options: [{ label: "A", description: "first" }], ...over });

  it("is the question card, answered by the question's id", async () => { // @covers FR-01.86
    const t = setup();
    await t.running();
    await t.server.request("q3", "item/tool/requestUserInput", { itemId: "u1", questions: [question({})] });
    expect(card(t)).toMatchObject({ kind: "question", questions: [{ question: "Which?", header: "Pick", options: [{ label: "A" }] }] });
    await t.frame({ type: "answer", id: card(t).id, answers: { "Which?": "A" } });
    expect(t.server.sent().at(-1)).toEqual({ id: "q3", result: { answers: { k1: { answers: ["A"] } } } });
    expect(t.server.problems).toEqual([]);
  });

  it("for a secret is declined without a card", async () => { // @covers FR-01.86
    const t = setup();
    await t.running();
    await t.server.request("q4", "item/tool/requestUserInput", { itemId: "u1", questions: [question({ isSecret: true })] });
    expect(t.session().items.some((i) => i.kind === "question")).toBe(false);
    expect(t.server.sent().at(-1)).toEqual({ id: "q4", result: { answers: {} } });
    expect(t.server.problems).toEqual([]);
  });
});

describe("everything else Codex asks", () => {
  it.each([
    ["item/permissions/requestApproval", { permissions: {}, scope: "turn" }],
    ["mcpServer/elicitation/request", { action: "decline", content: null, _meta: null }],
    ["applyPatchApproval", { decision: { denied: { rejection: "declined by the chat" } } }],
    ["execCommandApproval", { decision: { denied: { rejection: "declined by the chat" } } }],
  ])("%s is declined", async (method, result) => { // @covers FR-01.86
    const t = setup();
    await t.running();
    await t.server.request("q5", method, {});
    expect(t.server.sent().at(-1)).toEqual({ id: "q5", result });
    expect(t.session().items.some((i) => i.kind === "permission")).toBe(false);
    expect(t.server.problems).toEqual([]);
  });

  it.each(["item/tool/call", "account/chatgptAuthTokens/refresh", "something/new"])("%s gets an error, never a yes", async (method) => { // @covers FR-01.86
    const t = setup();
    await t.running();
    await t.server.request("q6", method, {});
    expect(t.server.sent().at(-1)).toMatchObject({ id: "q6", error: { message: "declined by the chat" } });
    expect(t.session().items.at(-1)).toMatchObject({ kind: "notice", level: "warn" });
    expect(t.session().meta().status).toBe("running");
  });
});
