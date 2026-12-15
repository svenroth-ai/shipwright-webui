import { setTimeout as sleep } from "node:timers/promises";
import { advanceInitialPrompt, type RunStore } from "./session-run.js";
import { NATIVE_FOOTER, readScreen } from "../assistant-answer/answer-screen.js";

const DISPATCH_TIMEOUT_MS = 3_000;
const DRAFT_WAIT_MS = 3_000;
const POLL_MS = 50;
const SETTLE_MS = 400;

type Capped = {
  resume: boolean;
  screen: () => string | null;
  verified: () => Promise<boolean>;
  accepted: () => Promise<boolean>;
};

type WriteFn = (data: string, onDone: (error?: Error) => void) => void;

// Resolves true only on a single error-free callback within the timeout.
// Any duplicate or late callback, throw, or timeout marks the state as tainted.
function writeOnce(write: WriteFn, data: string, state: { bad: boolean }): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      state.bad = true;
      resolve(false);
    }, DISPATCH_TIMEOUT_MS);
    const onDone = (error?: Error): void => {
      if (done) {
        state.bad = true;
        return;
      }
      done = true;
      clearTimeout(timer);
      if (error !== undefined) state.bad = true;
      resolve(error === undefined);
    };
    try {
      write(data, onDone);
    } catch {
      state.bad = true;
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(false);
      }
    }
  });
}

// This is a transport check, never proof of acceptance. Long native drafts may
// scroll. Only the blocking hook can compare the entire UTF-8 prompt digest.
function draftMatches(text: string, prompt: string, managedResume: boolean): boolean {
  const lines = text.trimEnd().split("\n");
  const footer = lines.pop()?.trim();
  // Claude shortens its footer while editing. This form never proves an empty input.
  if (footer !== NATIVE_FOOTER && footer !== "⏸ manual mode on" && footer !== "? for shortcuts") return false;
  if (managedResume && footer === "⏸ manual mode on" && lines[lines.length - 1]?.trim() === "") lines.pop();
  if (!/^[─━]{2,}$/.test(lines.pop()?.trim() ?? "")) return false;
  // Compare all visible draft content from the last glyph. A scrolled
  // viewport without a glyph must still contain a substantial exact tail.
  let start = lines.length - 1;
  while (start >= 0 && !/^\s*[❯>] /.test(lines[start])) start--;
  if (start < 0) {
    const expected = prompt.replace(/\s/g, "");
    let tail = "";
    for (let i = lines.length - 1; i >= 0; i--) {
      const row = lines[i].replace(/\s/g, "");
      if (!row || !expected.endsWith(row + tail)) break;
      tail = row + tail;
    }
    return tail.length >= 128;
  }
  const shown = lines.slice(start).join("").replace(/\s/g, "");
  return shown.slice(1) === prompt.replace(/\s/g, "");
}

async function waitForDraft(capped: Capped, prompt: string, baseline: string, current: () => boolean): Promise<string | null> {
  const deadline = performance.now() + DRAFT_WAIT_MS;
  let eligible: string | null = null;
  let since = 0;
  while (current() && performance.now() < deadline) {
    const snap = capped.screen();
    const state = readScreen(snap);
    if (snap === null || state.kind !== "prompt") return null;
    if (snap !== eligible) {
      eligible = snap !== baseline && !state.inputEmpty && draftMatches(snap, prompt, capped.resume) ? snap : null;
      since = performance.now();
    } else if (performance.now() - since >= SETTLE_MS) return snap;
    await sleep(POLL_MS);
  }
  return null;
}

async function sendCapped(
  capped: Capped,
  prompt: string,
  write: WriteFn,
  current: () => boolean,
): Promise<boolean> {
  if (!await capped.verified()) return false;
  const baseline = capped.screen();
  const empty = readScreen(baseline, capped.resume);
  if (baseline === null || empty.kind !== "prompt" || !empty.inputEmpty || prompt.trimEnd().endsWith("\\")) return false;
  if (!current()) return false;

  const state = { bad: false };
  // Keep the validated command unframed. Bracketed paste can turn a slash
  // command into pasted content. A byte drain is not permission to submit.
  if (!await writeOnce(write, prompt, state) || state.bad) return false;

  const draft = await waitForDraft(capped, prompt, baseline, current);
  if (draft === null || state.bad) return false;

  if (!await capped.verified()) return false;
  if (!current() || state.bad || capped.screen() !== draft) return false;

  if (!await writeOnce(write, "\r", state) || state.bad) return false;
  return current() && await capped.accepted() && !state.bad;
}

export async function dispatchInitialPrompt(input: {
  store: RunStore;
  taskId: string;
  runId: string;
  current: () => boolean;
  prompt: string;
  write: WriteFn;
  capped?: Capped;
}): Promise<boolean> {
  const { store, taskId, runId, current, prompt, write, capped } = input;
  try {
    if (!current() || !await advanceInitialPrompt(store, taskId, runId, "dispatching") || !current()) return false;
    const sent = capped === undefined
      ? await writeOnce(write, prompt + "\r", { bad: false })
      : await sendCapped(capped, prompt, write, current);
    return sent && current() && await advanceInitialPrompt(store, taskId, runId, "dispatched");
  } catch {
    return false;
  }
}
