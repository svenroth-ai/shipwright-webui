/*
 * chat-live-harness.ts — a thin driver around a REAL claude child for the
 * gated contract test (chat-cli-contract.live.test.ts). Not used by the engine
 * and never imported by a test that runs in CI.
 *
 * It speaks to the child only through chat-protocol.ts, so the live test proves
 * the production encoders and parser against the installed CLI.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { StringDecoder } from "node:string_decoder";

import { parseCliLine, type CliEvent } from "./chat-protocol.js";

export const FIXED_FLAGS = [
  "-p",
  "--input-format", "stream-json",
  "--output-format", "stream-json",
  "--verbose",
  "--include-partial-messages",
  "--replay-user-messages",
  "--permission-prompt-tool", "stdio",
] as const;

export type Reply = string | null;
export type RequestHandler = (ev: Extract<CliEvent, { kind: "permission_request" }>) => Reply;

export class LiveChild {
  readonly lines: string[] = [];
  readonly events: CliEvent[] = [];
  stderr = "";
  exit: { code: number | null } | null = null;
  private readonly child: ChildProcessWithoutNullStreams;
  private wake: (() => void) | null = null;
  private pending = "";

  constructor(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
    this.child = spawn(file, args, { cwd, env, shell: false, stdio: ["pipe", "pipe", "pipe"] });
    const decoder = new StringDecoder("utf8");
    this.child.stdout.on("data", (chunk: Buffer) => {
      this.pending += decoder.write(chunk);
      let i: number;
      while ((i = this.pending.indexOf("\n")) >= 0) {
        const raw = this.pending.slice(0, i).replace(/\r$/, "");
        this.pending = this.pending.slice(i + 1);
        if (raw.trim() === "") continue;
        this.lines.push(raw);
        this.events.push(parseCliLine(raw));
      }
      this.wake?.();
    });
    this.child.stderr.on("data", (d: Buffer) => {
      this.stderr = (this.stderr + d.toString("utf8")).slice(-4000);
    });
    this.child.stdin.on("error", () => {});
    this.child.on("exit", (code) => {
      this.exit = { code };
      this.wake?.();
    });
  }

  send(line: string): void {
    this.child.stdin.write(line);
  }

  endStdin(): void {
    this.child.stdin.end();
  }

  kill(): void {
    this.child.kill();
  }

  private async next(from: number, timeoutMs: number, label: string): Promise<CliEvent> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      if (from < this.events.length) return this.events[from] as CliEvent;
      if (this.exit !== null) throw new Error(`${label}: the CLI exited (code ${this.exit.code}) before it answered. stderr: ${this.stderr.slice(-400)}`);
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`${label}: no answer within ${timeoutMs} ms`);
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, Math.min(left, 500));
        this.wake = () => {
          clearTimeout(t);
          resolve();
        };
      });
    }
  }

  /**
   * Send `userLine` and read until the turn's `result`. A permission request goes to `onRequest`; a returned
   * line is written back. `onEvent` sees every event (for the interrupt step). Returns the events of the turn.
   */
  async turn(label: string, userLine: string, onRequest?: RequestHandler, onEvent?: (ev: CliEvent, index: number) => void, timeoutMs = 120_000): Promise<CliEvent[]> {
    const start = this.events.length;
    this.send(userLine);
    return this.readUntilResult(label, start, onRequest, onEvent, timeoutMs);
  }

  async readUntilResult(label: string, start: number, onRequest?: RequestHandler, onEvent?: (ev: CliEvent, index: number) => void, timeoutMs = 120_000): Promise<CliEvent[]> {
    let i = start;
    for (;;) {
      const ev = await this.next(i, timeoutMs, label);
      onEvent?.(ev, i);
      i++;
      if (ev.kind === "permission_request" && onRequest) {
        const reply = onRequest(ev);
        if (reply !== null) this.send(reply);
      }
      if (ev.kind === "result") return this.events.slice(start, i);
    }
  }

  /** Wait for the control_response of a control request sent outside a turn. */
  async controlResponse(requestId: string, timeoutMs = 30_000): Promise<Extract<CliEvent, { kind: "control_response" }>> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const hit = this.events.find((e): e is Extract<CliEvent, { kind: "control_response" }> => e.kind === "control_response" && e.requestId === requestId);
      if (hit) return hit;
      if (this.exit !== null || Date.now() > deadline) throw new Error(`no control_response for ${requestId}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  async waitForExit(timeoutMs: number): Promise<number | null> {
    const deadline = Date.now() + timeoutMs;
    while (this.exit === null) {
      if (Date.now() > deadline) throw new Error(`the CLI did not exit within ${timeoutMs} ms`);
      await new Promise((r) => setTimeout(r, 100));
    }
    return this.exit.code;
  }
}

export const initOf = (events: CliEvent[]): Extract<CliEvent, { kind: "init" }> | undefined => events.find((e): e is Extract<CliEvent, { kind: "init" }> => e.kind === "init");

export const resultOf = (events: CliEvent[]): Extract<CliEvent, { kind: "result" }> => events.find((e): e is Extract<CliEvent, { kind: "result" }> => e.kind === "result") as Extract<CliEvent, { kind: "result" }>;

/** All text the assistant produced in a turn. */
export function assistantText(events: CliEvent[]): string {
  return events.flatMap((e) => (e.kind === "assistant" ? e.blocks : [])).map((b) => (b.type === "text" ? b.text : "")).join("");
}

export function diagnostics(lines: CliEvent[]): string[] {
  return lines.filter((e): e is Extract<CliEvent, { kind: "diagnostic" }> => e.kind === "diagnostic").map((e) => `${e.reason}: ${e.sample}`);
}
