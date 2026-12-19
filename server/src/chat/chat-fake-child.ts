/*
 * chat-fake-child.ts — an in-memory claude child for the chat tests (FR-01.86,
 * E-18): the unit and integration tests inject `fakeSpawn().spawn` in place of
 * the real spawn function. Test-only helper.
 */
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";

import type { ChatChild, ChatSpawnFn } from "./chat-process.js";

export class FakeChatChild extends EventEmitter {
  pid: number | undefined = undefined;
  readonly written: string[] = [];
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  killed = false;
  /** Holds stdin writes back until released, to exercise backpressure. */
  holdWrites = false;
  private held: (() => void)[] = [];
  readonly stdin: Writable = new Writable({
    highWaterMark: 1,
    write: (chunk: Buffer, _enc, cb) => {
      this.written.push(chunk.toString("utf8"));
      if (this.holdWrites) this.held.push(cb);
      else cb();
    },
  });

  kill(): boolean {
    this.killed = true;
    this.emitExit(null, "SIGKILL");
    return true;
  }

  releaseWrites(): void {
    this.holdWrites = false;
    for (const cb of this.held.splice(0)) cb();
  }

  emitExit(code: number | null, signal: NodeJS.Signals | null = null): void {
    this.emit("exit", code, signal);
  }

  /** One CLI stdout line. */
  line(o: unknown): void {
    this.stdout.write(`${typeof o === "string" ? o : JSON.stringify(o)}\n`);
  }

  /** The lines written to stdin, parsed. */
  get sent(): Record<string, unknown>[] {
    return this.written.join("").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l) as Record<string, unknown>);
  }
}

export interface SpawnCall { file: string; argv: string[]; opts: { cwd: string; env: NodeJS.ProcessEnv } }

export function fakeSpawn(): { spawn: ChatSpawnFn; children: FakeChatChild[]; calls: SpawnCall[] } {
  const children: FakeChatChild[] = [];
  const calls: SpawnCall[] = [];
  const spawn: ChatSpawnFn = (file, argv, opts) => {
    calls.push({ file, argv, opts });
    const child = new FakeChatChild();
    children.push(child);
    return child as unknown as ChatChild;
  };
  return { spawn, children, calls };
}

/** What the real CLI prints at the start of a turn and at its end. */
export const initLine = (over: Record<string, unknown> = {}) => ({ type: "system", subtype: "init", model: "claude-fake-1", permissionMode: "default", session_id: "00000000-0000-4000-8000-0000000000aa", ...over });
export const resultLine = (over: Record<string, unknown> = {}) => ({ type: "result", subtype: "success", is_error: false, duration_ms: 1, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, ...over });
