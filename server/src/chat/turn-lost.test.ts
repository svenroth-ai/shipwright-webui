/* The runner program names every model of its step also when it loses the server (FR-01.86). */
import { spawn } from "node:child_process";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const RUNNER = fileURLToPath(new URL("./turn-runner-main.mjs", import.meta.url));
let server: http.Server | undefined;
afterEach(() => { server?.close(); });

/** A server that answers the step with `lines` and then drops the connection; what the runner printed. */
async function lost(lines: object[]) {
  server = http.createServer((req, res) => {
    req.resume();
    res.writeHead(200, { "content-type": "application/x-ndjson", "x-sw-turn-id": "t1" });
    res.write(lines.map((line) => `${JSON.stringify(line)}\n`).join(""), () => setTimeout(() => res.destroy(), 100));
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const env = { ...process.env, SHIPWRIGHT_TURN_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, SHIPWRIGHT_TURN_CHANGE: "c1", SHIPWRIGHT_TURN_SECRET: "stub" };
  const child = spawn(process.execPath, [RUNNER], { env, stdio: ["pipe", "pipe", "pipe"] });
  const printed: Record<string, unknown>[] = [];
  createInterface({ input: child.stdout }).on("line", (line) => printed.push(JSON.parse(line) as Record<string, unknown>));
  const code = new Promise<number | null>((resolve) => child.on("close", resolve));
  child.stdin.write(`${JSON.stringify({ type: "request", message_ids: [] })}\n`);
  return { code: await code, printed };
}

describe("a step whose connection breaks", () => {
  const started = { type: "started", session: "s1", model: "sonnet" };

  // @covers FR-01.86
  it("names the models seen so far in the outcome the runner writes itself, and passes their line on to nobody", async () => {
    const { code, printed } = await lost([started, { type: "model", models: ["sonnet", "opus"], line: false }, { type: "model", models: ["sonnet", "opus", "haiku"], line: false }]);
    expect(code).toBe(3);
    expect(printed.map((line) => line.type)).toEqual(["started", "outcome"]);
    expect(printed.at(-1)).toMatchObject({ ok: false, session: "s1", may_still_run: true, models: ["sonnet", "opus", "haiku"] });
  });

  // @covers FR-01.86
  it("writes a model line for each further model once, only for a core that takes it and only after `started`", async () => {
    const both = { type: "model", models: ["sonnet", "opus"], line: true };
    const { printed } = await lost([both, started, both, { type: "model", models: ["sonnet", "opus", "haiku"], line: true }]);
    expect(printed.slice(0, -1)).toEqual([started, { type: "model", model: "opus" }, { type: "model", model: "haiku" }]);
  });

  // @covers FR-01.86
  it("writes no model line and names nothing in the outcome for a name that is empty or no string", async () => {
    const { printed } = await lost([started, { type: "model", models: ["sonnet", "", "  ", 5, null, "opus"], line: true }]);
    expect(printed.slice(0, -1)).toEqual([started, { type: "model", model: "opus" }]);
    expect(printed.at(-1)).toMatchObject({ type: "outcome", models: ["sonnet", "opus"] });
  });

  // @covers FR-01.86
  it("names none where no second model was told", async () => {
    const { printed } = await lost([started]);
    expect(printed.at(-1)).toMatchObject({ ok: false });
    expect(printed.at(-1)).not.toHaveProperty("models");
  });
});
