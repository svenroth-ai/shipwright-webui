/*
 * The answer of POST /api/external/tasks/:id/launch (FR-01.86, unit 3, E-3): a
 * discriminated union. Target `terminal` carries the command strings, target
 * `chat` carries none - the chat owns the session, so no caller may copy or type
 * a command for it. Verbatim client mirror: client/src/types/launchResult.ts
 * (drift guard: server/src/test/launch-result-mirror.test.ts).
 */
export type LaunchTarget = "terminal" | "chat";

export type LaunchAnswer<TTask, TCommands> =
  | {
      target: "terminal";
      task: TTask;
      commands: TCommands;
      readinessChecked?: false;
    }
  | {
      target: "chat";
      task: TTask;
      /** True when this call began the conversation and sent the start text into it. */
      started: boolean;
      /** Set when the chat started but the task row could not be saved completely. */
      warning?: string;
    };
