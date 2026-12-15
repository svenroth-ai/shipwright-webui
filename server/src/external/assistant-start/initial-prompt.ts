import { advanceInitialPrompt, type RunStore } from "./session-run.js";

const DISPATCH_TIMEOUT_MS = 10_000;

export async function dispatchInitialPrompt(input: {
  store: RunStore;
  taskId: string;
  runId: string;
  current: () => boolean;
  prompt: string;
  write: (data: string, onDone: (error?: Error) => void) => void;
}): Promise<boolean> {
  const { store, taskId, runId, current, prompt, write } = input;
  try {
    if (!current() || !await advanceInitialPrompt(store, taskId, runId, "dispatching") || !current()) return false;
    const sent = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), DISPATCH_TIMEOUT_MS);
      try {
        write(prompt + "\r", (error) => {
          clearTimeout(timer);
          resolve(error === undefined);
        });
      } catch {
        clearTimeout(timer);
        resolve(false);
      }
    });
    return sent && current() && await advanceInitialPrompt(store, taskId, runId, "dispatched");
  } catch {
    return false;
  }
}
