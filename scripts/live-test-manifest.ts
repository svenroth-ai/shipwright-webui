/**
 * The single source of truth for the WebUI's live-test gate: test files that
 * start a REAL `claude` CLI process (and a real pty) and so run only when
 * `SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS=1` is set, by a person, on a machine
 * with an authenticated `claude` on PATH. They are deliberately excluded from
 * every CI workflow: `server/src/live-test-gate.test.ts` fails when a workflow
 * sets the variable or runs the live script.
 *
 * Two consumers share this file so there is exactly one list to keep current:
 * `scripts/run-live-tests.ts` (runs exactly these files with the gate set;
 * `npm run test:live` in server/) and `server/src/live-test-gate.test.ts`
 * (every listed file exists and is gated; every gated file is listed; every
 * proof names its requirement; no workflow opens the gate).
 *
 * The same gate idiom as Leadwright's `LEADWRIGHT_LIVE_CLAUDE_TESTS` suites,
 * so the two repos' live runs read alike (docs/live-tests.md).
 */

/** The one environment variable that opens the gate. */
export const LIVE_GATE_ENV = "SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS";

/** Every test file gated on `LIVE_GATE_ENV`, relative to the repo root. */
export const LIVE_TEST_FILES = [
  "server/src/external/assistant-start/start-route.live.test.ts",
  "server/src/external/assistant-answer/answer-route.live.test.ts",
  "server/src/external/assistant-start/start-route.wake.live.test.ts",
  "server/src/chat/chat-cli-contract.live.test.ts",
  "server/src/chat/chat-commands.live.test.ts",
  "server/src/chat/chat-cli-contract-take-back.live.test.ts",
  "server/src/chat/turn-step.live.test.ts",
] as const;

export interface LiveProof {
  /** The requirement (or requirement slice) whose proof lives only here. */
  requirement: string;
  /** Which of `LIVE_TEST_FILES` proves it. */
  files: readonly (typeof LIVE_TEST_FILES)[number][];
  /** Why this cannot be proven without a real `claude` process. */
  note: string;
}

/**
 * Live proofs the gate is meant to carry that have no test yet (carried over from WU 4A1/4A2 and their
 * reviews). Each becomes a gated file in the list above, with a proof below, when it is written; the
 * gate test keeps this list visible so none is dropped silently.
 */
export const PENDING_LIVE_PROOFS: readonly string[] = [
  "claude --resume <uuid> with the full --settings/--tools/--allowedTools perimeter resumes the transcript",
  "the waiting_for_you screen cues (permission prompt, folder-trust dialog, idle input box) match the real CLI screen",
  "when the transcript file first appears against the 120 s did_not_start window (file written before the first turn?), and for a resume",
  "a hard kill of the server (taskkill /F) with a running session: does claude.exe survive",
  "the transcript first user message equals firstPromptLine byte for byte for a task text with % & | ^ \" < >",
  "one process and one kill-tree check for the claude.exe pty; no trust dialog when <leadsRoot> is trusted (the one digit answer has its own gated file since WU 11)",
  "whether Leadwright generated --settings denies Read and Bash on daemon.token and the operator secret path",
];

/**
 * Every requirement a gated file proves. Not exhaustive of what the suites
 * exercise, but everything listed has no non-live proof of the same thing.
 */
export const LIVE_PROOFS: readonly LiveProof[] = [
  {
    requirement: "assistant-sessions AS-1 (a real assistant task starts through the start route in a server pty)",
    files: ["server/src/external/assistant-start/start-route.live.test.ts"],
    note: "POST /api/external/tasks/:id/start-in-terminal on a temp port, with a temp task list, a real PtyManager over node-pty and the real claude executable: the pty comes up, the process stays alive, the GET liveness answers running or waiting_for_you, never interrupted or did_not_start, and killing the pty records the session interrupted. The unit tests prove every refusal with a recording pty; only a real process shows the argv the route builds is one Claude Code accepts and keeps running.",
  },
  {
    requirement: "assistant-sessions AS-6 (a watcher answers an open AskUserQuestion menu with one raw digit through the answer route)",
    files: ["server/src/external/assistant-answer/answer-route.live.test.ts"],
    note: "A real claude in a real pty (production size 120 x 30, CLI default model) opens a single-question menu; the test checks the picker on the headless mirror and the pending AskUserQuestion in the real transcript, sends the answer through the route and waits for the tool_result and the reply. Unit tests prove every refusal and the exact bytes with a recording pty; only a real CLI shows whether the question is journaled before the answer (the contract's knownGap) and that one digit selects and submits.",
  },
  {
    requirement: "wake-session FR-01.78 (a real wake task starts through the start route with Leadwright's version 2 launch grammar, answers a first turn, and the daemon-only close route ends it)",
    files: ["server/src/external/assistant-start/start-route.wake.live.test.ts"],
    note: "Same server as AS-1 plus the wake-close route, on temp folders: a wake row with a wake launch spec (permission rules, a shim, the dontAsk mode) starts a real claude in a real pty; the test records the start time (alive, first output, first answer) in one WAKE-LIVE-MEASURE line, reads lastActivityAt from the liveness answer, and closes the task with the daemon token: done, terminal gone, no interruption recorded. Unit tests prove every refusal and the argv with a recording pty; only a real CLI shows it accepts the version 2 rule grammar and the dontAsk mode. First-turn token cost is not read by the test (it is in Claude Code's own transcript).",
  },
  {
    requirement: "FR-01.86 chat engine (the installed claude CLI keeps the stream-json control protocol the engine relies on)",
    files: ["server/src/chat/chat-cli-contract.live.test.ts"],
    note: "A real claude -p child in an empty temp folder with every fixed flag of the engine's argv, driven through chat-protocol.ts: two turns in one process, a can_use_tool request answered allow and deny, AskUserQuestion answered through updatedInput, plan approval (ExitPlanMode), interrupt, set_permission_mode, set_model, a slash command sent as the first user message, and exit on stdin EOF. Each step is its own named test. The control subset of stream-json is not a documented CLI contract, so only a real CLI shows it still holds; run it after every Claude Code upgrade and before a release (docs/live-tests.md).",
  },
  {
    requirement: "FR-01.86 chat slash commands (the installed claude CLI answers initialize with the command list, keeps the session id, and treats compact and clear the way the chat engine relies on)",
    files: ["server/src/chat/chat-commands.live.test.ts"],
    note: "A real claude -p child in an empty temp folder: the initialize answer lists the folder's own command (source project) and marks compact, context, usage, effort, mcp and clear as built-in; context, usage, effort and mcp end in a successful result without a model turn; compact after one turn prints the compact boundary; clear prints a reset line and a start line with a NEW session id; the start line carries the pre-bound session id on a fresh start, a resume and a fork; the user's Claude settings file is byte-identical afterwards. Only the compact and the clear exchange are recorded as fixtures. The initialize answer is never recorded or printed: it carries the operator's account. Run it after every Claude Code upgrade (docs/live-tests.md).",
  },
  {
    requirement: "FR-01.86 chat take-back (the installed claude CLI announces and replays the uuid of a sent message and takes a waiting one back)",
    files: ["server/src/chat/chat-cli-contract-take-back.live.test.ts"],
    note: "A real claude -p child in an empty temp folder: a user line with a uuid is announced with command_lifecycle lines and replayed with that uuid; cancel_async_message for a waiting message answers cancelled: true and it never runs; for a started one it answers cancelled: false. These shapes are not a documented CLI contract, so only a real CLI shows they still hold; run it after every Claude Code upgrade (docs/live-tests.md).",
  },
  {
    requirement: "FR-01.86 Shipwright turn port (a project command with allowed-tools does not run in an unattended step)",
    files: ["server/src/chat/turn-step.live.test.ts"],
    note: "A real claude -p child, started as a step starts it, in a temp folder with a project command whose frontmatter would pre-approve a tool outside the step's set, and the command's name as the prompt: the command does not run and its file is not written. Whether the CLI reads a text as a command is its own behaviour; run it after every Claude Code upgrade (docs/live-tests.md).",
  },
];
