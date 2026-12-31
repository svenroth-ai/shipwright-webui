/*
 * chat-wire-pin.test.ts — every program argument and every stdin line the chat gives the Claude child, pinned
 * byte for byte (FR-01.86). Written before the driver seam: the seam must not change one of them.
 */
import { describe, expect, it } from "vitest";

import { initLine, resultLine, TASK_UUID } from "./chat-fake-child.js";
import { ChatManager } from "./chat-manager.js";
import { harness, sendAs, type Harness } from "./chat-test-deps.js";

const PARENT = "99999999-8888-4777-8666-555555555555";
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 20));
/** The random parts are replaced; the task's own ids and every other byte stay. */
const stable = (s: string, h: Harness): string =>
  s.split(h.cwd).join("<cwd>").split(JSON.stringify(h.cwd).slice(1, -1)).join("<cwd>")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g, (u) => (u === TASK_UUID || u === PARENT ? u : "<id>"));

async function spawnArgv(h: Harness): Promise<string> {
  const mgr = new ChatManager(h.deps);
  await sendAs(mgr, "t1", { type: "send", text: "hello" });
  return stable(h.calls[0]!.argv.join(" | "), h);
}

const ask = (id: string, tool: string, input: unknown, extra: Record<string, unknown> = {}) =>
  ({ type: "control_request", request_id: id, request: { subtype: "can_use_tool", tool_name: tool, input, tool_use_id: `tu-${id}`, ...extra } });

describe("the bytes to the Claude child", () => {
  it("argv: a fresh, a resumed and a forked conversation", async () => { // @covers FR-01.86
    expect(await spawnArgv(harness())).toMatchInlineSnapshot(`"-p | --input-format | stream-json | --output-format | stream-json | --verbose | --include-partial-messages | --replay-user-messages | --permission-prompt-tool | stdio | --permission-mode | default | --session-id | 11111111-2222-4333-8444-555555555555 | --add-dir | <cwd> | --name | A task"`);
    const resumed = harness();
    resumed.state.sessionMtime = 1;
    expect(await spawnArgv(resumed)).toMatchInlineSnapshot(`"-p | --input-format | stream-json | --output-format | stream-json | --verbose | --include-partial-messages | --replay-user-messages | --permission-prompt-tool | stdio | --permission-mode | default | --add-dir | <cwd> | --resume | 11111111-2222-4333-8444-555555555555 | --name | A task"`);
    expect(await spawnArgv(harness({ parentSessionUuid: PARENT }))).toMatchInlineSnapshot(`"-p | --input-format | stream-json | --output-format | stream-json | --verbose | --include-partial-messages | --replay-user-messages | --permission-prompt-tool | stdio | --permission-mode | default | --session-id | 11111111-2222-4333-8444-555555555555 | --add-dir | <cwd> | --resume | 99999999-8888-4777-8666-555555555555 | --fork-session | --name | A task"`);
  });

  it("stdin: the start, a message, every answer, take back, stop, mode, model and Remote Control", async () => { // @covers FR-01.86
    const h = harness();
    const mgr = new ChatManager(h.deps);
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    const child = h.children[0]!;
    child.line(initLine({ mcp_servers: [{ name: "a", status: "pending" }], tools: ["Read"] }));
    await tick();
    const suggestions = [{ type: "addRules", destination: "session", rules: [] }];
    child.line(ask("r1", "Write", { file_path: "a" }, { permission_suggestions: suggestions }));
    child.line(ask("r2", "Bash", { command: "ls" }));
    child.line(ask("r3", "AskUserQuestion", { questions: [{ question: "Which?", header: "H", options: [{ label: "A" }] }] }));
    child.line(ask("r4", "ExitPlanMode", { plan: "p" }));
    child.line(ask("r5", "ExitPlanMode", { plan: "q" }));
    await tick();
    await sendAs(mgr, "t1", { type: "permission", id: "req:r1", decision: "allow", remember: true });
    await sendAs(mgr, "t1", { type: "permission", id: "req:r2", decision: "deny" });
    await sendAs(mgr, "t1", { type: "answer", id: "req:r3", answers: { "Which?": "A" } });
    await sendAs(mgr, "t1", { type: "plan", id: "req:r4", decision: "approve" });
    await sendAs(mgr, "t1", { type: "plan", id: "req:r5", decision: "keep_planning" });
    await sendAs(mgr, "t1", { type: "send", text: "while running" });
    const waiting = mgr.sessionOf("t1")!.items.find((i) => i.kind === "user" && i.queued)!;
    await sendAs(mgr, "t1", { type: "take_back", id: waiting.id, action: "remove" });
    await sendAs(mgr, "t1", { type: "stop" });
    child.line(resultLine());
    await tick();
    await sendAs(mgr, "t1", { type: "set_mode", mode: "plan" });
    await sendAs(mgr, "t1", { type: "set_model", model: "sonnet" });
    mgr.remote.set("t1", true);
    expect(stable(child.written.join(""), h).split("\n")).toMatchInlineSnapshot(`
      [
        "{"type":"control_request","request_id":"init-<id>","request":{"subtype":"initialize"}}",
        "{"type":"user","uuid":"<id>","session_id":"11111111-2222-4333-8444-555555555555","message":{"role":"user","content":"hello"},"parent_tool_use_id":null}",
        "{"type":"control_request","request_id":"<id>","request":{"subtype":"mcp_status"}}",
        "{"type":"control_response","response":{"subtype":"success","request_id":"r1","response":{"behavior":"allow","updatedInput":{"file_path":"a"},"updatedPermissions":[{"type":"addRules","destination":"session","rules":[]}]}}}",
        "{"type":"control_response","response":{"subtype":"success","request_id":"r2","response":{"behavior":"deny","message":"The user denied this tool call."}}}",
        "{"type":"control_response","response":{"subtype":"success","request_id":"r3","response":{"behavior":"allow","updatedInput":{"questions":[{"question":"Which?","header":"H","options":[{"label":"A"}]}],"answers":{"Which?":"A"}}}}}",
        "{"type":"control_response","response":{"subtype":"success","request_id":"r4","response":{"behavior":"allow","updatedInput":{"plan":"p"}}}}",
        "{"type":"control_response","response":{"subtype":"success","request_id":"r5","response":{"behavior":"deny","message":"The user wants to keep planning. Do not start implementing yet."}}}",
        "{"type":"user","uuid":"<id>","session_id":"11111111-2222-4333-8444-555555555555","message":{"role":"user","content":"while running"},"parent_tool_use_id":null}",
        "{"type":"control_request","request_id":"tb-<id>","request":{"subtype":"cancel_async_message","message_uuid":"<id>"}}",
        "{"type":"control_request","request_id":"int-<id>","request":{"subtype":"interrupt"}}",
        "{"type":"control_request","request_id":"<id>","request":{"subtype":"mcp_status"}}",
        "{"type":"control_request","request_id":"mode-<id>","request":{"subtype":"set_permission_mode","mode":"plan"}}",
        "{"type":"control_request","request_id":"model-<id>","request":{"subtype":"set_model","model":"sonnet"}}",
        "{"type":"control_request","request_id":"rc-<id>","request":{"subtype":"remote_control","enabled":true}}",
        "",
      ]
    `);
    mgr.killAll();
  });
});
