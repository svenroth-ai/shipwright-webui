/*
 * leadwright-cli-client.test-fixtures.ts — shared fakes for the Leadwright CLI
 * client tests (assistant-sessions WU B2): a scripted spawn that records argv,
 * options and stdin, and canned contract / refusal replies.
 */
import path from "node:path";
import { vi } from "vitest";

import { LEADWRIGHT_CLI_CONTRACT_VERSION } from "./leadwright-cli-client.js";
import { fakeChild, type FakeChild } from "./leadwright-process.test-fixtures.js";

export const CHECKOUT = path.join("C:", "lw-checkout");
export const SECRET = "A".repeat(20) + "b".repeat(20) + "_-9";

export interface Scripted {
  stdout: unknown;
  code: number | null;
  stderrChunks?: Buffer[];
}

/** A spawn fake that answers each call with the next scripted reply and records argv, options and stdin. */
export function scriptedSpawn(replies: Scripted[]) {
  const calls: Array<{ command: string; args: string[]; options: Record<string, unknown>; stdin: string; child: FakeChild }> = [];
  const spawn = vi.fn((command: string, args: string[], options: Record<string, unknown>) => {
    const child = fakeChild();
    const call = { command, args, options, stdin: "", child };
    calls.push(call);
    child.stdin.on("data", (chunk: Buffer) => {
      call.stdin += chunk.toString("utf-8");
    });
    const reply = replies.shift() ?? { stdout: "", code: 1 };
    setImmediate(() => {
      const text = typeof reply.stdout === "string" ? reply.stdout : JSON.stringify(reply.stdout);
      if (text) child.stdout.emit("data", Buffer.from(text));
      for (const chunk of reply.stderrChunks ?? []) child.stderr.emit("data", chunk);
      child.emit("close", reply.code, null);
    });
    return child;
  });
  return { spawn, calls };
}

export const contractReply = (version = LEADWRIGHT_CLI_CONTRACT_VERSION): Scripted => ({
  stdout: { contractVersion: version, ok: true, command: "contract", secretsContractVersion: 2, commands: [] },
  code: 0,
});
export const refusal = (code: string, extra: Record<string, unknown> = {}) => ({
  contractVersion: LEADWRIGHT_CLI_CONTRACT_VERSION,
  ok: false,
  command: "state update",
  error: { code, message: `refused: ${code}`, ...extra },
});
export const secretDeps = { readFileSync: () => `${SECRET}\n`, existsSync: () => false, homedir: () => path.join("C:", "home"), env: {} };
