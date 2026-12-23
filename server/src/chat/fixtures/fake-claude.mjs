// A scripted stand-in for `claude -p --input-format stream-json ...` (FR-01.86, E-18).
// Used by the process tests and by the isolated-stack E2E spec; it speaks the shapes the live
// contract test recorded (fixtures/*.stream.txt) and is driven by the text of the user message:
//   code       a reply with a fenced code block
//   hello      one streamed text turn            write   a Write permission request, then a result
//   ask        an AskUserQuestion request        plan    an ExitPlanMode request
//   long       a slow stream, ends on interrupt  argv    a turn that prints this process's argv
//   /context, /recap, /goal, /skill-doctor, /reload-skills   a local command: one assistant line, a result, no echo of the message (/usage-credits is listed but the chat refuses it)
//   /compact   the compact sequence (status lines, boundary, summary line, local echo, result)
//   step       runs `npm test` as a tool for ~7 s, then a reply (the status line names it)
//   autocompact  an automatic compaction inside a turn (~2.5 s: status compacting, status without, boundary), then a reply
//   garbage    unknown and non-JSON lines first  big     a 100 KB tool result
//   die        exits with code 3 mid-turn        split   a text turn with a multi-byte character cut across two writes
//   agent      plays one agent task (status lines of the real CLI, constructed from the field lists), ~2 s while it runs
//   shell      leaves a background shell running after the turn   shellstop  the shell ends (an empty background list)
//   team       a background shell and an agent in one activity group; the agent runs ~6 s and has its own transcript file
//   elsewhere  a Write permission request that is decided elsewhere after ~2.5 s (control_cancel_request); the turn goes on
//   publish    a repository change, two pull request lines and a notice (each sent twice), then a reply
//   hold       one tool line, then silence until interrupt (a turn that stands still while a test acts on a waiting message)
//   pickup     a tool runs, then the next waiting message is taken AT THE TOOL BOUNDARY (replay, started, a `queued_command` attachment in the session file) and answered in the same turn
// A user line with a `uuid` is announced like the real CLI does it (command_lifecycle queued, started, completed) and replayed with that uuid. It waits in a queue
// while a turn runs, is written to the session file only when it starts, and `cancel_async_message` takes it out of the queue (cancelled: true; false once started).
// Title switches: "[no-take-back]" answers the cancel with unsupported_request; "[take-late]" starts the message first and then answers cancelled: false;
// "[slow-take-back]" cancels at once and answers 2.5 s later (a page can leave meanwhile).
// Control requests are answered like the real CLI; an interrupt first withdraws every open request (control_cancel_request, turn ends error_during_execution).
// `remote_control` on answers with a session address `https://claude.ai/code/session_FIXTURE` and then prints bridge_state ready and connected;
// a title with "[remote-off-refuse]" refuses the switch-off (the bridge stays up); a task title with "[remote-refuse]" answers it with an error instead, one with "[remote-message]" sends a message "from the phone" 700 ms after connecting
// (command_lifecycle queued and started, init, the user line with the announced uuid, a reply, the result, command_lifecycle completed).
// `initialize` answers with a fixed command list; unanswered with "[no-commands]" in the title or SHIPWRIGHT_CHAT_FAKE_NO_INITIALIZE=1.
// On the isolated browser stack every start adds "<session> resume|new" to <home>/.claude/fake-claude-starts.log. stdin EOF: exit 0.
import { createInterface } from "node:readline";
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { commandList, publishedLines } from "./fake-claude-data.mjs";

const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
let mode = flag("--permission-mode") ?? "default";
let model = flag("--model") ?? "claude-fake-1";
const sessionId = flag("--session-id") ?? flag("--resume") ?? "00000000-0000-4000-8000-0000000000aa";
let n = 0;
let interrupted = false;
const waiting = new Map();

// Like the real CLI, keep the session JSONL at <home>/.claude/projects/<encoded-cwd>/<session>.jsonl, so the server's discovery sees it.
// Only on the isolated browser stack (its HOME is a temp folder); the process tests never touch a real home.
function record(entry) {
  if (process.env.SHIPWRIGHT_E2E_ISOLATED !== "1") return;
  try {
    const dir = join(homedir(), ".claude", "projects", process.cwd().replace(/[^A-Za-z0-9]/g, "-"));
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, `${sessionId}.jsonl`), `${JSON.stringify({ sessionId, ...entry })}\n`);
  } catch { /* the stand-in never fails a turn over its transcript */ }
}

function recordAgent(agentId, content) {
  if (process.env.SHIPWRIGHT_E2E_ISOLATED !== "1") return;
  try {
    const dir = join(homedir(), ".claude", "projects", process.cwd().replace(/[^A-Za-z0-9]/g, "-"), sessionId, "subagents");
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, `agent-${agentId}.jsonl`), `${JSON.stringify({ type: "assistant", message: { role: "assistant", content } })}\n`);
  } catch { /* as above */ }
}

if (process.env.SHIPWRIGHT_E2E_ISOLATED === "1") {
  try {
    mkdirSync(join(homedir(), ".claude"), { recursive: true });
    appendFileSync(join(homedir(), ".claude", "fake-claude-starts.log"), `${sessionId} ${argv.includes("--resume") ? "resume" : "new"}\n`);
  } catch { /* the trace is for the browser test only */ }
}

const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const id = (p) => `${p}_${String(++n).padStart(4, "0")}`;

function init() {
  out({ type: "system", subtype: "init", cwd: process.cwd(), session_id: sessionId, model, permissionMode: mode, capabilities: { control: true } });
}
function result(subtype = "success", text = "") {
  out({ type: "result", subtype, is_error: subtype !== "success", duration_ms: 12, total_cost_usd: 0.001, result: text, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } });
}
async function say(text, parts = 3) {
  const msg = id("msg");
  out({ type: "stream_event", event: { type: "message_start", message: { id: msg } } });
  out({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
  const size = Math.max(1, Math.ceil(text.length / parts));
  for (let i = 0; i < text.length; i += size) {
    out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: text.slice(i, i + size) } } });
    await sleep(5);
  }
  out({ type: "stream_event", event: { type: "content_block_stop", index: 0 } });
  out({ type: "assistant", message: { id: msg, role: "assistant", content: [{ type: "text", text }] } });
  record({ type: "assistant", message: { id: msg, role: "assistant", content: [{ type: "text", text }] } }); // like the real CLI's transcript: the earlier conversation reads it back
  out({ type: "stream_event", event: { type: "message_stop" } });
}
function ask(toolName, input, requestId = id("req")) {
  out({ type: "control_request", request_id: requestId, request: { subtype: "can_use_tool", tool_name: toolName, input, tool_use_id: id("toolu"), ...(toolName === "Write" ? { permission_suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }] } : {}) } });
  return new Promise((resolve) => waiting.set(requestId, resolve));
}

/** The CLI takes a request back: the line it prints, and the turn's side of it. */
function withdraw(requestId) {
  out({ type: "control_cancel_request", request_id: requestId });
  waiting.get(requestId)?.({ withdrawn: true });
  waiting.delete(requestId);
}

const COMMANDS = commandList(flag("--name") ?? "");
const noInitialize = process.env.SHIPWRIGHT_CHAT_FAKE_NO_INITIALIZE === "1" || (flag("--name") ?? "").includes("[no-commands]");
const LOCAL_ANSWERS = { "/recap": "Recap: you said hello.", "/goal": "Goal set.", "/skill-doctor": "Skills loaded: my-skill, demo:review", "/reload-skills": "Skills reloaded." };
const isLocal = (text) => ["/context", "/compact", ...Object.keys(LOCAL_ANSWERS)].includes(text.trim().split(/\s+/)[0]);
const typedCommand = (text) => { const w = text.trim().split(/\s+/)[0]; return w.startsWith("/") ? COMMANDS.find((c) => !c.builtin && c.name === w.slice(1)) : undefined; };
// The real CLI's echo of a typed command carries the arguments in a <command-args> element when there are any (recorded live, unit 3b).
const commandEcho = (cmd, text) => {
  const args = text.trim().split(/\s+/).slice(1).join(" ");
  return `<command-message>${cmd.name}</command-message>\n<command-name>/${cmd.name}</command-name>${args ? `\n<command-args>${args}</command-args>` : ""}`;
};

async function turn(text, uuid) {
  if ((flag("--name") ?? "").includes("[hang-start]")) return new Promise(() => {}); // no init: the chat stays "starting"
  interrupted = false;
  const word = text.trim().split(/\s+/)[0];
  if (word === "/compact") {
    out({ type: "system", subtype: "status", status: "compacting" });
    if ((flag("--name") ?? "").includes("[slow-compact]")) await sleep(2500); // a visible compaction for the browser test
    out({ type: "system", subtype: "status", status: null, compact_result: "success" });
    init();
    out({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "manual", pre_tokens: 4321 } });
    out({ type: "user", message: { role: "user", content: "This session is being continued from a previous conversation. SUMMARY-OF-THE-CONVERSATION" } });
    out({ type: "user", message: { role: "user", content: "<local-command-stdout>Compacted </local-command-stdout>" }, parent_tool_use_id: null, isReplay: true });
    return result();
  }
  init();
  if (!isLocal(text)) { // the replay sits INSIDE the message's own turn, after its start line (probe, CLI 2.1.353); a local command prints none
    const cmd = typedCommand(text);
    out({ type: "user", message: { role: "user", content: cmd ? commandEcho(cmd, text) : text }, parent_tool_use_id: null, ...(uuid ? { uuid } : {}), isReplay: true });
  }
  if (word === "/context") {
    out({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "text", text: "Context usage: 12,000 of 200,000 tokens (6%)" }] } });
    return result();
  }
  if (LOCAL_ANSWERS[word]) {
    out({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "text", text: LOCAL_ANSWERS[word] }] } });
    return result();
  }
  if (word === "die") process.exit(3);
  if (word === "garbage") {
    process.stdout.write("this is not json\n");
    out({ type: "from_the_future", x: 1 });
    out({ type: "system", subtype: "brand_new_thing" });
  }
  if (word === "argv") await say(JSON.stringify({ argv, cwd: process.cwd(), env: { NOFLICKER: process.env.CLAUDE_CODE_NO_FLICKER ?? null, LEAD: process.env.LEADWRIGHT_TASK_ID ?? null } }), 1);
  else if (word === "split") {
    const bytes = Buffer.from(`${JSON.stringify({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "text", text: "grüße 😀 ok" }] } })}\n`, "utf8");
    const cut = bytes.indexOf(0xc3) + 1;
    process.stdout.write(bytes.subarray(0, cut));
    await sleep(30);
    process.stdout.write(bytes.subarray(cut));
  } else if (word === "write") {
    const input = { file_path: "hello.txt", content: "hi" };
    const toolId = id("toolu");
    const decision = await ask("Write", input);
    if (decision.withdrawn) return result("error_during_execution");
    if (decision.behavior === "allow") {
      out({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "tool_use", id: toolId, name: "Write", input }] } });
      out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolId, content: "File created", is_error: false }] } });
      await say("written");
    } else await say(`denied: ${decision.message ?? ""}`);
  } else if (word === "ask") {
    const questions = [{ question: "Which colour?", header: "Colour", multiSelect: false, options: [{ label: "Red", description: "r" }, { label: "Green", description: "g" }] }];
    const decision = await ask("AskUserQuestion", { questions });
    if (decision.withdrawn) return result("error_during_execution");
    await say(`you chose ${JSON.stringify(decision.updatedInput?.answers ?? {})}`);
  } else if (word === "plan") {
    const decision = await ask("ExitPlanMode", { plan: "1. do the thing" });
    if (decision.withdrawn) return result("error_during_execution");
    await say(decision.behavior === "allow" ? "plan approved" : "keep planning");
  } else if (word === "elsewhere") {
    const requestId = id("req");
    const answered = ask("Write", { file_path: "elsewhere.txt", content: "hi" }, requestId);
    await Promise.race([answered, sleep(2500)]);
    if (waiting.has(requestId)) withdraw(requestId);
    await sleep(1500);
    await say("Decided elsewhere, carrying on.");
  } else if (word === "hold") {
    const toolId = id("toolu");
    out({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "tool_use", id: toolId, name: "Bash", input: { command: "sleep 600", description: "Wait" } }] } });
    while (!interrupted) await sleep(50);
    return result("error_during_execution");
  } else if (word === "pickup") {
    const toolId = id("toolu");
    out({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "tool_use", id: toolId, name: "Bash", input: { command: "sleep 4", description: "Wait" } }] } });
    for (let i = 0; i < 300 && !queue.some((q) => q.uuid); i++) await sleep(100);
    await sleep(2500); // the message stays visibly waiting for a moment
    out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolId, content: "done waiting", is_error: false }] } });
    const picked = takeMidTurn(queue.find((q) => q.uuid)?.uuid);
    await say(picked === null ? "Nothing was waiting." : `Picked up: ${picked}`);
  } else if (word === "publish") {
    for (const line of publishedLines(process.cwd())) out(line);
    await say("Published.");
  } else if (word === "agent") {
    // Shapes of the task_* lines are constructed from the field lists of the spec, not captured.
    const toolId = id("toolu");
    const input = { description: "Check the readme", subagent_type: "general-purpose", prompt: "Read the readme and report." };
    out({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "tool_use", id: toolId, name: "Agent", input }] } });
    out({ type: "system", subtype: "task_started", task_id: "task_agent_1", tool_use_id: toolId, description: "Check the readme", subagent_type: "general-purpose", is_backgrounded: false, task_type: "local_agent", prompt: input.prompt });
    out({ type: "system", subtype: "task_summary", detail: "Reading README.md" });
    await sleep(1200);
    out({ type: "system", subtype: "task_progress", task_id: "task_agent_1", tool_use_id: toolId, description: "Check the readme", usage: { total_tokens: 1200, tool_uses: 2, duration_ms: 1200 }, last_tool_name: "Read" });
    await sleep(800);
    out({ type: "system", subtype: "task_updated", task_id: "task_agent_1", patch: { status: "completed", end_time: 1 } });
    out({ type: "system", subtype: "task_notification", task_id: "task_agent_1", tool_use_id: toolId, status: "completed", summary: "The readme explains the setup", usage: { total_tokens: 1500, tool_uses: 3, duration_ms: 2000 } });
    out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolId, content: "## Findings\n\n- **Setup** is described\n- Licence is MIT", is_error: false }] } });
    out({ type: "system", subtype: "task_summary", detail: null });
    await say("The agent is done.");
  } else if (word === "team") {
    const [agentTool, shellTool] = [id("toolu"), id("toolu")];
    const input = { description: "Check the readme", subagent_type: "general-purpose", prompt: "Read the readme and report." };
    out({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "tool_use", id: shellTool, name: "Bash", input: { command: "npm run dev", run_in_background: true, description: "Dev server" } }] } });
    out({ type: "system", subtype: "task_started", task_id: "task_shell_team", tool_use_id: shellTool, description: "Dev server", is_backgrounded: true, task_type: "local_bash" });
    out({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "task_shell_team", task_type: "local_bash", description: "Dev server", start_time: 1 }] });
    out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: shellTool, content: "Started in the background", is_error: false }] } });
    out({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "tool_use", id: agentTool, name: "Agent", input }] } });
    recordAgent("agentteam1", [{ type: "tool_use", id: "toolu_sub_1", name: "Read", input: { file_path: "README.md" } }]);
    out({ type: "system", subtype: "task_started", task_id: "agentteam1", tool_use_id: agentTool, description: "Check the readme", subagent_type: "general-purpose", is_backgrounded: false, task_type: "local_agent", prompt: input.prompt });
    out({ type: "system", subtype: "task_progress", task_id: "agentteam1", tool_use_id: agentTool, description: "Check the readme", usage: { total_tokens: 1200, tool_uses: 1, duration_ms: 500 }, last_tool_name: "Read" });
    await sleep(6000);
    out({ type: "system", subtype: "task_updated", task_id: "agentteam1", patch: { status: "completed", end_time: 1 } });
    out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: agentTool, content: "## Findings\n\n- **Setup** is described", is_error: false }] } });
    await say("The team is done.");
  } else if (word === "step") {
    const toolId = id("toolu");
    out({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "tool_use", id: toolId, name: "Bash", input: { command: "npm test", description: "Run the tests" } }] } });
    await sleep(7000);
    out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolId, content: "all green", is_error: false }] } });
    await say("The tests passed.");
  } else if (word === "autocompact") {
    out({ type: "system", subtype: "status", status: "compacting", compact_output_chars: 0 });
    await sleep(2500);
    out({ type: "system", subtype: "status", status: null, compact_result: "success" });
    out({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "auto", pre_tokens: 152969 } });
    await say("Compacted on its own.");
  } else if (word === "shell") {
    const toolId = id("toolu");
    const input = { command: "npm run dev", run_in_background: true, description: "Dev server" };
    out({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "tool_use", id: toolId, name: "Bash", input }] } });
    out({ type: "system", subtype: "task_started", task_id: "task_shell_1", tool_use_id: toolId, description: "Dev server", is_backgrounded: true, task_type: "local_bash" });
    out({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "task_shell_1", task_type: "local_bash", description: "Dev server", start_time: 1 }] });
    out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolId, content: "Started in the background", is_error: false }] } });
    await say("The dev server runs.");
  } else if (word === "shellstop") {
    out({ type: "system", subtype: "background_tasks_changed", tasks: [] });
    await say("The dev server stopped.");
  } else if (word === "code") {
    await say("Here is a small script:\n\n```ts\nexport const add = (a: number, b: number) => a + b;\n```\n\nIt adds two numbers.", 4);
  } else if (word === "big") {
    const toolId = id("toolu");
    out({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "tool_use", id: toolId, name: "Read", input: { file_path: "big.txt" } }] } });
    out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolId, content: "x".repeat(100_000), is_error: false }] } });
    await say("read");
  } else if (word === "long") {
    for (let i = 0; i < 400 && !interrupted; i++) await say(`${i} `, 1);
    if (interrupted) return result("error_during_execution");
  } else await say(word === "hello" ? "Hello from the stand-in" : `echo: ${text}`);
  result();
}

const PHONE_UUID = "00000000-0000-4000-8000-0000000000bb";
async function phoneTurn() {
  out({ type: "command_lifecycle", command_uuid: PHONE_UUID, state: "queued" });
  out({ type: "command_lifecycle", command_uuid: PHONE_UUID, state: "started" });
  init();
  out({ type: "user", message: { role: "user", content: [{ text: "Hello from the phone", type: "text" }] }, parent_tool_use_id: null, uuid: PHONE_UUID, isReplay: true, origin: { kind: "human" } });
  await say("Reply to the phone");
  result();
  out({ type: "command_lifecycle", command_uuid: PHONE_UUID, state: "completed" });
}
const remoteTitle = flag("--name") ?? "";
let bridgeOn = false;
function remoteControl(m) {
  if (m.request.enabled !== true && remoteTitle.includes("[remote-off-refuse]")) return out({ type: "control_response", response: { subtype: "error", request_id: m.request_id, error: "Cannot disconnect now." } }); // a refused switch-off: the bridge stays up
  if (m.request.enabled !== true) { bridgeOn = false; return out({ type: "control_response", response: { subtype: "success", request_id: m.request_id } }); }
  if (remoteTitle.includes("[remote-refuse]")) return out({ type: "control_response", response: { subtype: "error", request_id: m.request_id, error: "Remote Control is not available for this account." } });
  bridgeOn = true;
  out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: { session_url: "https://claude.ai/code/session_FIXTURE", connect_url: "https://claude.ai/code?environment=", environment_id: "", bridge_epoch: 1, bridge_session_id: "cse_FIXTURE", keeps_session_on_exit: false } } });
  out({ type: "system", subtype: "bridge_state", state: "ready" });
  setTimeout(() => {
    if (!bridgeOn) return;
    out({ type: "system", subtype: "bridge_state", state: "connected", bridge_epoch: 1 });
    if (remoteTitle.includes("[remote-message]")) setTimeout(() => { if (bridgeOn) enqueue({ run: phoneTurn }); }, 700);
  }, 400);
}

// The CLI's queue: one turn at a time, a message waiting in it can still be cancelled or be taken mid-turn.
const queue = [];
const midTurn = [];
let pumping = false;
let closing = false;
const lifecycle = (uuid, state) => { if (uuid) out({ type: "command_lifecycle", command_uuid: uuid, state }); };
function enqueue(entry) { queue.push(entry); void pump(); }
async function pump() {
  if (pumping) return;
  pumping = true;
  while (queue.length > 0) {
    const next = queue.shift();
    if (next.run) await next.run();
    else {
      lifecycle(next.uuid, "started");
      record({ type: "user", message: { role: "user", content: next.content } });
      await turn(next.content, next.uuid);
      lifecycle(next.uuid, "completed");
      for (const uuid of midTurn.splice(0)) lifecycle(uuid, "completed");
    }
  }
  pumping = false;
  if (closing) process.exit(0);
}
/** Takes the waiting message `uuid` into the running turn, as the real CLI does at a tool boundary; returns its text or null. */
function takeMidTurn(uuid) {
  const at = queue.findIndex((q) => q.uuid && q.uuid === uuid);
  if (at < 0) return null;
  const [entry] = queue.splice(at, 1);
  out({ type: "user", message: { role: "user", content: entry.content }, parent_tool_use_id: null, uuid: entry.uuid, isReplay: true });
  lifecycle(entry.uuid, "started");
  midTurn.push(entry.uuid);
  record({ type: "attachment", isSidechain: false, timestamp: new Date().toISOString(), attachment: { type: "queued_command", prompt: entry.content, source_uuid: entry.uuid, commandMode: "prompt", rowSource: "local" } });
  return entry.content;
}
function cancel(m) {
  const uuid = m.request.message_uuid;
  if (remoteTitle.includes("[no-take-back]")) return out({ type: "control_response", response: { subtype: "error", request_id: m.request_id, error: "Unsupported control request subtype: cancel_async_message", error_code: "unsupported_request" } });
  if (remoteTitle.includes("[take-late]")) takeMidTurn(uuid); // it has started by the time the cancel arrives
  const at = queue.findIndex((q) => q.uuid && q.uuid === uuid);
  if (at < 0) return out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: { cancelled: false } } });
  queue.splice(at, 1);
  lifecycle(uuid, "cancelled");
  const answer = () => out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: { cancelled: true, message_uuid: uuid } } });
  if (remoteTitle.includes("[slow-take-back]")) setTimeout(answer, 2500);
  else answer();
}

createInterface({ input: process.stdin }).on("line", (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.type === "user") {
    const content = typeof m.message?.content === "string" ? m.message.content : "";
    const uuid = typeof m.uuid === "string" ? m.uuid : undefined;
    lifecycle(uuid, "queued");
    enqueue({ uuid, content });
  } else if (m.type === "control_response") {
    waiting.get(m.response?.request_id)?.(m.response?.response ?? {});
    waiting.delete(m.response?.request_id);
  } else if (m.type === "control_request") {
    const sub = m.request?.subtype;
    if (sub === "initialize") {
      if (!noInitialize) out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: { commands: COMMANDS, models: [{ value: "default", resolvedModel: "claude-opus-5-5" }, { value: "opus", resolvedModel: "claude-opus-5-5" }, { value: "sonnet", resolvedModel: "claude-sonnet-5-5" }, { value: "haiku", resolvedModel: "claude-haiku-5-5" }, { value: "fable", resolvedModel: "claude-fable-5-2", displayName: "Fable 5.2" }] } } });
      return;
    }
    if (sub === "remote_control") return remoteControl(m);
    if (sub === "cancel_async_message") return cancel(m);
    if (sub === "interrupt") { interrupted = true; for (const k of Array.from(waiting.keys())) withdraw(k); }
    if (sub === "set_model") model = m.request.model;
    if (sub === "set_permission_mode") mode = m.request.mode;
    out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: sub === "set_model" ? { model } : sub === "set_permission_mode" ? { mode } : sub === "interrupt" ? { still_queued: [] } : {} } });
  }
}).on("close", () => { closing = true; if (!pumping) process.exit(0); });
