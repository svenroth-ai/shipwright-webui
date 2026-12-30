/*
 * The Inbox answers of a Shipwright 2.0 change: which `sw` commands run, where,
 * and what a refusal reads like. A stand-in process; invented changes only.
 */
import { describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn, CliChildSpawnResult } from "./cli-child-spawn.js";
import { createSwRunCommands, parseSwAnswerRequest, swAnswerCommands } from "./sw-decide.js";
import { swConfirmAction, swProjectQuestions } from "./sw-inbox.js";
import type { SwStatus } from "./sw-status-reader.js";

const card = { decision_id: "one-clarify", question: "Right?", answer: "Yes.", proposal: "# Change: one", delta_digest: "abc", unavailable: null };
const { shown } = swConfirmAction(card) as { shown: string };
const confirm = { type: "confirm", decisionId: "one-clarify", digest: "abc", shown } as const;
const asks = { id: "two-answer", question: "Which way?", type: "engineering", affected: ["FR-01.01"] };
const status = {
  schema_version: 1,
  changes: [
    { id: "one", confirmation: card },
    { id: "two", question: { question: "Which way?", answer_kind: "decision", decision: asks, unavailable: null } },
    { id: "three", question: { question: "Failed", answer_kind: "resume", decision: null, unavailable: null } },
    { id: "four", confirmation: { ...card, unavailable: "No decision is recorded for this change" } },
  ],
} as unknown as SwStatus;

const ok = { code: 0, stdout: "", stderr: "" };
const listing = "worktree C:/p\nHEAD a\nbranch refs/heads/main\n\nworktree C:/p/.worktrees/two\nHEAD b\nbranch refs/heads/change/two\n";
const spawner = (results: Record<string, CliChildSpawnResult> = {}) =>
  vi.fn<CliChildSpawnFn>(async (bin, args) => (bin === "git" ? { ...ok, stdout: listing } : (results[args[2]] ?? ok)));

describe("Shipwright 2.0 Inbox answers", () => {
  // @covers FR-01.04
  it("offers an action only for what sw can record", () => {
    const rows = swProjectQuestions("p", { status, error: null });
    expect(Object.fromEntries(rows.map((r) => [r.refId, r.action]))).toEqual({
      one: { type: "confirm", decisionId: "one-clarify", digest: "abc", shown },
      two: { type: "answer", decisionId: "two-answer", question: "Which way?" },
      three: { type: "resume", question: "Failed" },
      four: undefined,
    });
  });

  // @covers FR-01.04
  it("confirms with exactly the shown decision and digest", () => {
    const plan = swAnswerCommands(status, "one", confirm);
    expect(plan).toEqual({
      commands: [{ args: ["-m", "sw", "decide", "one"], input: '{"id":"one-clarify","delta_digest":"abc","confirmation":true}' }],
    });
  });

  // @covers FR-01.04
  it("records the answer with the exported decision fields, then resumes", () => {
    const plan = swAnswerCommands(status, "two", { type: "answer", decisionId: "two-answer", question: "Which way?", answer: "Left." });
    if (!("commands" in plan)) throw new Error(plan.refused);
    expect(plan.commands.map((c) => c.args[2])).toEqual(["decide", "resume"]);
    expect(JSON.parse(plan.commands[0].input!)).toEqual({ ...asks, answer: "Left." });
  });

  // @covers FR-01.04
  it("only resumes a stop that needs no decision, and only the one that was shown", () => {
    const resume = parseSwAnswerRequest({ type: "resume", question: "Failed" })!;
    expect(swAnswerCommands(status, "three", resume)).toEqual({ commands: [{ args: ["-m", "sw", "resume", "three"] }] });
    expect(swAnswerCommands(status, "three", { type: "resume", question: "Another failure" })).toHaveProperty("refused");
    expect(swAnswerCommands(status, "two", { type: "resume", question: "Which way?" })).toHaveProperty("refused");
    expect(parseSwAnswerRequest({ type: "resume" })).toBeNull();
  });

  // @covers FR-01.04
  it("says that a killed resume may or may not have resumed", async () => {
    const spawn = spawner({ resume: { code: 124, stdout: "", stderr: "", spawnError: "timeout" } });
    await expect(createSwRunCommands(spawn)("C:/p", "three", [{ args: ["-m", "sw", "resume", "three"] }])).rejects.toThrow(
      "did not finish within 180 seconds. It is not known whether it resumed.",
    );
  });

  // @covers FR-01.04
  it("refuses what the export no longer offers", () => {
    for (const [id, request] of [
      ["one", { ...confirm, digest: "old" }],
      ["one", { ...confirm, shown: "another text" }],
      ["four", confirm],
      ["two", { type: "answer", decisionId: "two-answer", question: "Another?", answer: "x" }],
      ["three", { type: "answer", decisionId: "x", question: "Failed", answer: "x" }],
      ["gone", confirm],
    ] as const) {
      expect(swAnswerCommands(status, id, request)).toHaveProperty("refused");
    }
  });

  // @covers FR-01.04
  it("keeps an unavailable stop read only and binds Approve to the shown text", () => {
    const unavailable = { question: "Which way?", answer_kind: "decision", decision: asks, unavailable: "Blocked." };
    expect(swProjectQuestions("p", { status: { schema_version: 1, changes: [{ id: "x", question: unavailable }] } as never, error: null })[0].action).toBeUndefined();
    expect((swConfirmAction({ ...card, proposal: "# Change: one, reworded" }) as { shown: string }).shown).not.toBe(shown);
  });

  // @covers FR-01.04
  it("says that a killed write has an unknown outcome", async () => {
    const spawn = spawner({ decide: { code: 124, stdout: "", stderr: "", spawnError: "timeout" } });
    await expect(createSwRunCommands(spawn)("C:/p", "one", [{ args: ["-m", "sw", "decide", "one"], input: "{}" }])).rejects.toThrow(
      "did not finish within 180 seconds. It is not known what was recorded",
    );
  });

  // @covers FR-01.04
  it("accepts only a complete request", () => {
    expect(parseSwAnswerRequest({ type: "answer", decisionId: "a", question: "q", answer: "  " })).toBeNull();
    expect(parseSwAnswerRequest({ type: "answer", decisionId: "a", question: "q", answer: "x".repeat(10_001) })).toBeNull();
    expect(parseSwAnswerRequest({ type: "confirm", decisionId: "a", digest: "d" })).toBeNull();
    expect(parseSwAnswerRequest(null)).toBeNull();
  });

  // @covers FR-01.04
  it("runs each command once in the change's worktree, else in the project", async () => {
    const spawn = spawner();
    const commands = [{ args: ["-m", "sw", "decide", "two"], input: "{}" }, { args: ["-m", "sw", "resume", "two"] }];
    await createSwRunCommands(spawn)("C:/p", "two", commands);
    expect(spawn.mock.calls.slice(1).map(([, args, o]) => [args[2], o.cwd, o.input])).toEqual([
      ["decide", "C:/p/.worktrees/two", "{}"],
      ["resume", "C:/p/.worktrees/two", undefined],
    ]);
    spawn.mockClear();
    await createSwRunCommands(spawn)("C:/p", "one", [commands[0]]);
    expect(spawn.mock.calls[1][2].cwd).toBe("C:/p");
  });

  // @covers FR-01.04
  it("passes a refusal on as sw worded it and runs nothing after it", async () => {
    const refusal = { code: 2, stdout: "", stderr: '{"step": "stop", "reason": "Commit pending changes:\\nx"}' };
    const commands = [{ args: ["-m", "sw", "decide", "two"], input: "{}" }, { args: ["-m", "sw", "resume", "two"] }];
    const first = spawner({ decide: refusal });
    await expect(createSwRunCommands(first)("C:/p", "two", commands)).rejects.toThrow("Commit pending changes:\nx");
    expect(first).toHaveBeenCalledTimes(2);
    await expect(createSwRunCommands(spawner({ resume: refusal }))("C:/p", "two", commands)).rejects.toThrow(
      "The decision is recorded, but resuming the change failed: Commit pending changes",
    );
  });
});
