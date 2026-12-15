/*
 * session-run.ts — start once, and know whether the session still runs
 * (assistant-sessions WU 4A2, brief 4b; spike WU S verdicts on liveness).
 *
 * Start once across processes. Every WebUI server on the machine shares one
 * task list (`<registryDir>/sdk-sessions.json`). Before the start route
 * creates the session's process it writes the task row's `assistantSession`
 * record under the task list's lock (`SdkSessionsStore.persist(underLock)`,
 * which re-reads and merges the file inside the lock first), and refuses when
 * a record is already there and not interrupted. Two servers, or one server
 * restarted mid-start, therefore cannot both run `claude --session-id` for
 * one task: the second sees the first's record. A failed spawn takes the
 * record back (only its own run, by `runId`).
 *
 * Liveness (`assessLiveness`), one answer per task:
 *   not_started       no session was started
 *   running           its process runs in this server
 *   waiting_for_you   it runs here and sits on a CLI permission prompt or the
 *                     folder-trust dialog (spike 2b: default permission mode
 *                     brings the prompts back); never reported as running
 *   did_not_start     it runs here but no transcript appeared within
 *                     DID_NOT_START_MS of the start (spike: an unknown skill
 *                     idles silently; a dialog before the first turn)
 *   running_elsewhere another live WebUI server runs it (its screen is not
 *                     visible from here)
 *   interrupted       its process is gone before the task was done: the
 *                     terminal closed, the idle reaper, Claude Code exited,
 *                     or the server that ran it restarted. The WebUI never
 *                     starts it again by itself; a new start resumes it.
 *   done              the task is done
 *
 * Precedence: done > recorded interrupted > (runs here: waiting_for_you >
 * did_not_start > running) > starting here (counts as running) >
 * running_elsewhere > interrupted.
 *
 * An interrupted session is recorded on the row (`interruptedAt`) by
 * whichever path sees it first: the pty exit, a liveness read, the start
 * route, and one pass at server boot (a restart is when every pty dies; that
 * pass also catches sessions WU 4A1 started before this record existed). No
 * standing timer: a dead OTHER server is seen on the next read.
 *
 * The pre-spawn window: between the record's write and the pty's creation
 * this server's own run has no pty. `STARTS_IN_FLIGHT` (the start route's
 * in-progress set, shared here) makes that window read as running, and every
 * interruption write re-checks it under the lock, so no reader marks a start
 * that is about to spawn.
 *
 * Owner liveness is a pid check (`process.kill(pid, 0)`): a reused pid makes
 * a dead server look alive and the task reads `running_elsewhere` until that
 * pid exits. Recorded as a residual in the ADR.
 */
import { randomUUID } from "node:crypto";

import { defaultIsPidAlive } from "../../core/session-info/remote-control.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import type { AssistantInterruptReason, AssistantSessionMode, AssistantSessionRecord } from "../../core/task-assistant-session.js";

/** No transcript this long after the start: the session did not start. */
export const DID_NOT_START_MS = 120_000;

/** This server process; `instance` tells it apart from a later process with the same pid. */
export const THIS_SERVER = { pid: process.pid, instance: randomUUID() } as const;

/**
 * The assistant of a session whose start is not known (recorded by the boot
 * pass); never resumed. Parentheses keep it outside ASSISTANT_ID_RE
 * ([a-z0-9-]), so no real assistant id can ever equal it.
 */
export const UNKNOWN_ASSISTANT = "(unknown)";

/** The owner such a record carries: no server ran it. */
const UNKNOWN_OWNER = { pid: 0, instance: "unknown" } as const;

/**
 * The assistant whose session it is, or null when the starter is not known.
 * Read compatibility: records written before the sentinel carried the bare
 * literal "unknown" (a valid assistant id); they are told apart from an
 * assistant really named "unknown" by their unknown owner (pid 0, instance
 * "unknown"), which a real start never writes.
 */
export function sessionAssistant(record: Pick<AssistantSessionRecord, "assistant" | "owner">): string | null {
  if (record.assistant === UNKNOWN_ASSISTANT) return null;
  const legacyUnknown = record.assistant === "unknown" && record.owner.pid === UNKNOWN_OWNER.pid && record.owner.instance === UNKNOWN_OWNER.instance;
  return legacyUnknown ? null : record.assistant;
}

/** Tasks whose start route request runs in this server right now (record written, pty maybe not yet). */
export const STARTS_IN_FLIGHT = new Set<string>();

/** pty (its meta object) -> the run it was spawned for: an exit marks only its own run, never a newer start. */
export const SPAWNED_RUNS = new WeakMap<object, string>();

/** How long a start waits for a killed pty of the task to exit before it may start again. */
export const STOP_WAIT_MS = 30_000;

/** Every answer of the liveness read; the published start contract lists the same set (contracts/start-in-terminal.contract.json). */
export const LIVENESS_STATES = ["not_started", "running", "waiting_for_you", "did_not_start", "running_elsewhere", "interrupted", "done"] as const;

export type Liveness = (typeof LIVENESS_STATES)[number];

export type LivenessReport =
  | { liveness: Exclude<Liveness, "interrupted"> }
  | { liveness: "interrupted"; reason: AssistantInterruptReason; recorded: boolean };

export interface LivenessInput {
  row: Pick<ExternalTask, "state" | "launchedAt" | "assistantSession">;
  /** The program of this server's pty for the task, or undefined when there is none. */
  ptyProgram: string | undefined;
  isClaudeProgram: (program: string) => boolean;
  /** The pty's visible screen text (headless mirror), when there is one. */
  screen: string | null;
  transcriptExists: boolean;
  /**
   * The transcript's last-modified time (ms), when known. For a RESUMED session the transcript exists from the
   * earlier run, so only a write at or after the record's `startedAt` shows the resumed session began (WU 4A3).
   * `undefined` (not read) keeps the existence rule; `null` means no transcript.
   */
  transcriptMtimeMs?: number | null;
  now: number;
  self?: { pid: number; instance: string };
  /** This server is starting the task right now (the caller passes STARTS_IN_FLIGHT's answer). */
  startingHere?: boolean;
  isPidAlive?: (pid: number) => boolean;
}

/** Claude Code's own permission prompt and folder-trust dialog, near the bottom of the screen. */
export const PERMISSION_CUES = [/Do you want to (proceed|make this edit|create|overwrite|allow|run|fetch)\b/i, /requested permissions to/i];
export const TRUST_CUES = [/Yes, I trust this folder/i, /Is this a project you created or one you trust/i, /Do you trust the files in this folder/i];
const WAITING_CUES = [...PERMISSION_CUES, ...TRUST_CUES];
export const WAITING_TAIL_LINES = 20;

/**
 * The CLI's own selection menu under the question: a highlighted NUMBERED option or the confirm footer.
 * A bare line-leading `❯ ` is also Claude Code's idle input box, so it is not a cue on its own (WU 4A3).
 */
export const MENU_MARKER = /^\s*❯\s*\d+\.|Enter to confirm|Esc to cancel/m;

export function screenWaitsForYou(screen: string | null): boolean {
  if (!screen) return false;
  const lines = screen.split("\n").filter((l) => l.trim() !== "");
  const tail = lines.slice(-WAITING_TAIL_LINES).join("\n");
  return MENU_MARKER.test(tail) && WAITING_CUES.some((re) => re.test(tail));
}

export function assessLiveness(input: LivenessInput): LivenessReport {
  const { row } = input;
  if (row.state === "done") return { liveness: "done" };
  const record = row.assistantSession;
  // A Claude Code pty for the task in this server outranks a recorded interruption (another server's boot pass cannot see it).
  const runsHere = input.ptyProgram !== undefined && input.isClaudeProgram(input.ptyProgram);
  if (record?.interruptedAt !== undefined && !runsHere) return { liveness: "interrupted", reason: record.interruptReason ?? "process_exited", recorded: true };
  if (record === undefined && row.launchedAt === undefined && !runsHere) return { liveness: "not_started" };
  if (runsHere) {
    if (screenWaitsForYou(input.screen)) return { liveness: "waiting_for_you" };
    const startedAt = Date.parse(record?.startedAt ?? row.launchedAt ?? "");
    // A resume reuses the earlier run's transcript: it counts only once written since this start.
    const writtenSinceStart = record?.mode !== "resume" || input.transcriptMtimeMs === undefined
      ? input.transcriptExists
      : input.transcriptMtimeMs !== null && Number.isFinite(startedAt) && input.transcriptMtimeMs >= startedAt;
    if (!writtenSinceStart && Number.isFinite(startedAt) && input.now - startedAt >= DID_NOT_START_MS) return { liveness: "did_not_start" };
    return { liveness: "running" };
  }
  if (input.startingHere === true) return { liveness: "running" };
  if (record === undefined) return { liveness: "interrupted", reason: "owner_unknown", recorded: false };
  const self = input.self ?? THIS_SERVER;
  if (record.owner.instance === self.instance) return { liveness: "interrupted", reason: "process_exited", recorded: false };
  const alive = input.isPidAlive ?? defaultIsPidAlive;
  if (record.owner.pid !== self.pid && alive(record.owner.pid)) return { liveness: "running_elsewhere" };
  return { liveness: "interrupted", reason: "owner_gone", recorded: false };
}

// ---------------------------------------------------------------------------
// Writes under the task list's lock
// ---------------------------------------------------------------------------

export interface RunStore {
  persist(underLock?: (sessions: Map<string, ExternalTask>) => void): Promise<void>;
  /** After a failed write: the row and the store's merge baseline from disk again (no foreign change read back as ours). */
  refreshRowFromDisk?(taskId: string): Promise<unknown>;
}

async function resync(store: RunStore, taskId: string): Promise<void> {
  await store.refreshRowFromDisk?.(taskId).catch(() => undefined);
}

type Prior = Pick<ExternalTask, "state" | "launchedAt" | "assistantSession">;

export type SlotClaim =
  | { ok: true; record: AssistantSessionRecord; prior: Prior }
  | { ok: false; error: "task_not_found" | "launch_invalid_state" | "claim_changed" | "already_started" | "session_of_another_assistant" | "assistant_prompt_outcome_unknown" };

/** "free": never started; "interrupted": may start again (resume); "taken": refuse. */
export function slotOf(row: Pick<ExternalTask, "launchedAt" | "assistantSession">): "free" | "interrupted" | "taken" {
  if (row.assistantSession?.interruptedAt !== undefined) return "interrupted";
  return row.assistantSession === undefined && row.launchedAt === undefined ? "free" : "taken";
}

/**
 * Compare-and-set before the spawn: under the lock, the row must still be
 * claimed by `assistant`, not done, and in the slot the caller planned from
 * (`free`, or `interrupted` for a start again). Throws when the task list
 * cannot be written; then nothing may start.
 */
export async function claimStartSlot(store: RunStore, taskId: string, assistant: string, plan: { mode: AssistantSessionMode; from: "free" | "interrupted"; pendingInitialPrompt?: boolean }, now: Date, self = THIS_SERVER): Promise<SlotClaim> {
  const { mode, from } = plan;
  let result: SlotClaim = { ok: false, error: "task_not_found" };
  const record: AssistantSessionRecord = { runId: randomUUID(), assistant, mode, startedAt: now.toISOString(), owner: { pid: self.pid, instance: self.instance }, ...(plan.pendingInitialPrompt ? { initialPrompt: "pending" as const } : {}) };
  let touched: ExternalTask | undefined;
  let prior: Prior | undefined;
  try {
    await store.persist((sessions) => {
      const row = sessions.get(taskId);
      if (row === undefined) return;
      if (row.state === "done") return void (result = { ok: false, error: "launch_invalid_state" });
      if (row.claimedBy !== assistant) return void (result = { ok: false, error: "claim_changed" });
      if (slotOf(row) !== from) return void (result = { ok: false, error: "already_started" });
      if (row.assistantSession !== undefined && sessionAssistant(row.assistantSession) !== assistant) return void (result = { ok: false, error: "session_of_another_assistant" });
      const initial = row.assistantSession?.initialPrompt;
      if (initial === "dispatching" || (initial === "dispatched" && (mode !== "resume" || plan.pendingInitialPrompt))) {
        return void (result = { ok: false, error: "assistant_prompt_outcome_unknown" });
      }
      if (initial === "dispatched") record.initialPrompt = initial;
      prior = { state: row.state, launchedAt: row.launchedAt, assistantSession: row.assistantSession };
      touched = row;
      Object.assign(row, { state: "awaiting_external_start", launchedAt: record.startedAt, assistantSession: record });
      result = { ok: true, record, prior };
    });
  } catch (err) {
    // Not written: take the change back in memory too, so no later save writes a start that never happened.
    if (touched !== undefined && prior !== undefined) restore(touched, prior);
    await resync(store, taskId);
    throw err;
  }
  return result;
}

function restore(row: ExternalTask, prior: Prior): void {
  row.state = prior.state;
  if (prior.launchedAt === undefined) delete row.launchedAt;
  else row.launchedAt = prior.launchedAt;
  if (prior.assistantSession === undefined) delete row.assistantSession;
  else row.assistantSession = prior.assistantSession;
}

/** Run a row write; when the write fails, put the row back in memory so no later save writes it. */
async function writeRow(store: RunStore, taskId: string, change: (row: ExternalTask) => boolean): Promise<boolean> {
  let touched: ExternalTask | undefined;
  let prior: Prior | undefined;
  try {
    await store.persist((sessions) => {
      const row = sessions.get(taskId);
      if (row === undefined) return;
      const before: Prior = { state: row.state, launchedAt: row.launchedAt, assistantSession: row.assistantSession };
      if (change(row)) {
        touched = row;
        prior = before;
      }
    });
  } catch (err) {
    if (touched !== undefined && prior !== undefined) restore(touched, prior);
    await resync(store, taskId);
    throw err;
  }
  return touched !== undefined;
}

/** The current run alone may advance the durable first-prompt dispatch state. */
export async function advanceInitialPrompt(store: RunStore, taskId: string, runId: string, to: "dispatching" | "dispatched"): Promise<boolean> {
  return writeRow(store, taskId, (row) => {
    const current = row.assistantSession;
    const from = to === "dispatching" ? "pending" : "dispatching";
    if (current?.runId !== runId || current.initialPrompt !== from || current.interruptedAt !== undefined || row.state === "done") return false;
    row.assistantSession = { ...current, initialPrompt: to };
    return true;
  });
}

/** The spawn failed: put the row back as it was, if the record is still this run's. */
export async function releaseStartSlot(store: RunStore, taskId: string, runId: string, prior: Prior): Promise<void> {
  await writeRow(store, taskId, (row) => {
    if (row.assistantSession?.runId !== runId) return false;
    restore(row, prior);
    return true;
  });
}

/**
 * Record an interrupted session on the row. Only when the row still carries
 * the run that was assessed (or, for a session started before WU 4A2, still
 * none), the task is not done and `stillGone()` still holds under the lock
 * (a start may have created the process meanwhile): a newer start is never marked.
 * A row with no record gets one whose assistant is UNKNOWN_ASSISTANT: who started that
 * transcript is not known (an ordinary launch, or another claimant), so no
 * assistant ever resumes it.
 */
export async function recordInterrupted(store: RunStore, taskId: string, expectedRunId: string | undefined, reason: AssistantInterruptReason, now: Date, stillGone: () => boolean = () => true): Promise<boolean> {
  return writeRow(store, taskId, (row) => {
    if (row.state === "done" || row.assistantSession?.interruptedAt !== undefined) return false;
    if (row.assistantSession?.runId !== expectedRunId || !stillGone()) return false;
    const base = row.assistantSession ?? { runId: randomUUID(), assistant: UNKNOWN_ASSISTANT, mode: "start" as const, startedAt: row.launchedAt ?? now.toISOString(), owner: { ...UNKNOWN_OWNER } };
    row.assistantSession = { ...base, interruptedAt: now.toISOString(), interruptReason: reason };
    return true;
  });
}
