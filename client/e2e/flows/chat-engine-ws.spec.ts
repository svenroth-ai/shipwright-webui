/*
 * chat-engine-ws.spec.ts — the chat engine over a real WebSocket on the isolated
 * production stack (FR-01.86; AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10).
 *
 * The CLI is the scripted stand-in `server/src/chat/fixtures/fake-claude.mjs`,
 * reached through the test seam `SHIPWRIGHT_CHAT_CLI_OVERRIDE` that isolated-stack.mjs
 * sets (honoured only on an isolated loopback stack, E-18). There is no chat screen in
 * this unit, so the "client" is a WebSocket opened inside the page, which makes the browser
 * send the real Origin and Sec-Fetch-Site headers.
 */
import { assertHomeIsUnderTemp } from "../helpers/leads-home-guard";
import { cleanupCwd, cleanupTask, createTask, makeTaskCwd } from "../helpers/task-fixture";
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** A launch from a script has no browser headers; the chat starts only for a request the chat guard passes (review round 3). */
const sameOrigin = (page: { url(): string }): Record<string, string> => ({ origin: new URL(page.url()).origin, "sec-fetch-site": "same-origin" });


/** A JSON page on the server's own port: the origin the operator-route guard knows as "own" (the harness serves the client from another port). */
const serverOrigin = () => `http://127.0.0.1:${process.env.PORT ?? "3847"}/api/projects`;
type Frame = { type: string; [k: string]: unknown };
const taskViewOf = async (request: import("@playwright/test").APIRequestContext, value: string) => {
  const res = await request.put("/api/settings", { data: { taskView: value } });
  expect(res.ok()).toBe(true);
};

/** Mark the folder as one Claude Code trusts (the server reads <home>/.claude.json). */
async function trustFolder(cwd: string): Promise<void> {
  assertHomeIsUnderTemp(undefined, undefined, "the Claude trust file"); // never write a trust entry into a real home (the isolated stack sets an isolated one)
  const real = await fs.realpath(cwd);
  const file = path.join(os.homedir(), ".claude.json");
  let existing: { projects?: Record<string, unknown> } = {};
  try {
    existing = JSON.parse(await fs.readFile(file, "utf8")) as typeof existing;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(`refusing to overwrite ${file}: it cannot be read or parsed`); // never replace a file we could not read
  }
  existing.projects = { ...existing.projects, [real]: { hasTrustDialogAccepted: true } };
  await fs.writeFile(file, JSON.stringify(existing), "utf8");
}

async function open(page: Page, name: string, taskId: string): Promise<void> {
  await page.evaluate(({ name, taskId }) => {
    const w = window as unknown as Record<string, { frames: Frame[]; ws: WebSocket; state: string }>;
    const ws = new WebSocket(`${location.origin.replace("http", "ws")}/api/chat/${taskId}/ws`);
    const entry = { frames: [] as Frame[], ws, state: "connecting" };
    w[name] = entry;
    ws.onopen = () => { entry.state = "open"; };
    ws.onclose = () => { entry.state = "closed"; };
    ws.onmessage = (e) => entry.frames.push(JSON.parse(String(e.data)) as Frame);
  }, { name, taskId });
}
const send = (page: Page, name: string, frame: unknown) => page.evaluate(({ name, frame }) => (window as unknown as Record<string, { ws: WebSocket }>)[name]?.ws.send(JSON.stringify(frame)), { name, frame });
const frames = (page: Page, name: string) => page.evaluate((n) => (window as unknown as Record<string, { frames: Frame[] }>)[n]?.frames ?? [], name);
const state = (page: Page, name: string) => page.evaluate((n) => (window as unknown as Record<string, { state: string }>)[n]?.state, name);
const lastSnapshotItems = async (page: Page, name: string) => ((await frames(page, name)).find((f) => f.type === "snapshot")?.items ?? []) as Frame[];
const turnEnds = async (page: Page, name: string) => (await frames(page, name)).filter((f) => f.type === "turn_end").length;
const items = async (page: Page, name: string) => {
  // Fold the frames the way a client would: snapshot, then added / updated.
  const out: Frame[] = [];
  for (const f of await frames(page, name)) {
    if (f.type === "snapshot") out.splice(0, out.length, ...(f.items as Frame[]));
    else if (f.type === "item_added") out.push(f.item as Frame);
    else if (f.type === "item_updated") {
      const i = out.findIndex((x) => x.id === f.id);
      if (i >= 0) out[i] = { ...out[i], ...(f.patch as object), ...(typeof f.appendText === "string" ? { text: `${String(out[i]?.text ?? "")}${f.appendText}` } : {}) };
    }
  }
  return out;
};

test.describe("chat engine over WebSocket", () => {
  // @covers FR-01.86
  test("the whole conversation, one writer, lifecycle", async ({ page, request }) => {
    test.setTimeout(90_000);
    const cwd = await makeTaskCwd("chat-engine-");
    const taskId = await createTask(request, cwd, "Chat engine e2e");
    try {
      await trustFolder(cwd);
      await page.goto(serverOrigin()); // the server's own origin: what the guard accepts without fetch metadata (E-8)

      // AC-1: off by default, no upgrade, nothing started.
      await taskViewOf(request, "terminal");
      await open(page, "off", taskId);
      await expect.poll(() => state(page, "off")).toBe("closed");
      expect((await frames(page, "off")).length).toBe(0);

      await taskViewOf(request, "chat");
      await open(page, "a", taskId);
      await expect.poll(() => state(page, "a")).toBe("open");
      await expect.poll(async () => (await frames(page, "a")).length).toBeGreaterThan(0); // AC-6: the snapshot opens the stream
      expect((await frames(page, "a"))[0]).toMatchObject({ type: "snapshot", items: [] });

      // AC-2, AC-3: the first message starts one process; text arrives, the turn ends with usage.
      await send(page, "a", { type: "send", text: "hello" });
      await expect.poll(() => turnEnds(page, "a")).toBe(1);
      const first = await items(page, "a");
      expect(first.map((i) => i.kind)).toEqual(["user", "assistant_text"]);
      expect(first[1]?.text).toBe("Hello from the stand-in");
      expect((await frames(page, "a")).find((f) => f.type === "turn_end")).toMatchObject({ ok: true });

      // AC-2: argv has the fixed flags, the session id and the plugin-free add-dir; AC-8 safety: no shell.
      await send(page, "a", { type: "send", text: "argv" });
      await expect.poll(() => turnEnds(page, "a")).toBe(2);
      const argvText = String((await items(page, "a")).filter((i) => i.kind === "assistant_text").at(-1)?.text);
      const probe = JSON.parse(argvText) as { argv: string[]; env: { NOFLICKER: string | null } };
      for (const flag of ["-p", "--input-format", "stream-json", "--output-format", "--permission-prompt-tool", "stdio", "--session-id", "--name", "--add-dir"]) expect(probe.argv).toContain(flag);
      expect(probe.env.NOFLICKER).toBeNull();

      // AC-6: a second socket attaches to the same process and replays the conversation.
      await open(page, "b", taskId);
      await expect.poll(async () => (await lastSnapshotItems(page, "b")).length).toBeGreaterThanOrEqual(4);

      // AC-8: while the chat runs, the terminal prewarm is refused and no shell is created.
      const prewarm = await request.post(`/api/terminal/${taskId}/spawn`);
      expect(prewarm.status()).toBe(409);
      expect((await prewarm.json()).error).toBe("chat_target"); // FR-01.86 unit 3 (E-11): the answer names the target, the running chat is not a refusal for it
      // E-2: a launch of a task whose chat already runs is no refusal either: nothing is started a second time.
      const launch = await request.post(`/api/external/tasks/${taskId}/launch`, { data: {}, headers: sameOrigin(page) });
      expect(launch.status()).toBe(200);
      expect(await launch.json()).toMatchObject({ target: "chat", started: false });

      // AC-4: permission pending, allow with the original input.
      await send(page, "a", { type: "send", text: "write" });
      await expect.poll(async () => (await items(page, "a")).some((i) => i.kind === "permission" && i.state === "pending")).toBe(true);
      const permission = (await items(page, "a")).find((i) => i.kind === "permission") as Frame;
      await send(page, "b", { type: "permission", id: permission.id, decision: "allow" });
      await expect.poll(() => turnEnds(page, "a")).toBe(3);
      expect((await items(page, "a")).find((i) => i.kind === "permission")).toMatchObject({ state: "allowed" });
      await send(page, "a", { type: "permission", id: permission.id, decision: "deny" }); // first answer wins
      await expect.poll(async () => (await frames(page, "a")).some((f) => f.type === "error" && f.code === "already_decided")).toBe(true);

      // AC-5: AskUserQuestion answered by question text.
      await send(page, "a", { type: "send", text: "ask" });
      await expect.poll(async () => (await items(page, "a")).some((i) => i.kind === "question" && i.state === "pending")).toBe(true);
      const question = (await items(page, "a")).find((i) => i.kind === "question") as Frame;
      await send(page, "a", { type: "answer", id: question.id, answers: { "Which colour?": "Green" } });
      await expect.poll(() => turnEnds(page, "a")).toBe(4);
      expect(String((await items(page, "a")).filter((i) => i.kind === "assistant_text").at(-1)?.text)).toContain("Green");

      // AC-7: stop interrupts a long turn and the session stays usable; the mode allowlist holds.
      await send(page, "a", { type: "send", text: "long" });
      await expect.poll(async () => (await items(page, "a")).filter((i) => i.kind === "assistant_text").length).toBeGreaterThan(5);
      await send(page, "a", { type: "stop" });
      await expect.poll(() => turnEnds(page, "a")).toBe(5);
      expect((await frames(page, "a")).filter((f) => f.type === "turn_end").at(-1)).toMatchObject({ ok: false });
      await send(page, "a", { type: "set_mode", mode: "bypassPermissions" });
      await expect.poll(async () => (await frames(page, "a")).some((f) => f.type === "error" && f.code === "invalid_mode")).toBe(true);
      await send(page, "a", { type: "set_mode", mode: "plan" });
      await expect.poll(async () => (await frames(page, "a")).some((f) => f.type === "status" && (f.meta as { mode?: string }).mode === "plan")).toBe(true);
      await send(page, "a", { type: "send", text: "hello" });
      await expect.poll(() => turnEnds(page, "a")).toBe(6);

      // The end frame stops the chat: the clients are told, their sockets close, a reconnect starts clean.
      await send(page, "a", { type: "end" });
      await expect.poll(() => state(page, "a")).toBe("closed");
      expect((await frames(page, "a")).some((f) => f.type === "status" && (f.meta as { endedReason?: string }).endedReason === "stopped")).toBe(true);
      // A reconnect may reach the dying entry first (its child has not exited yet) and is closed again; retry until it gets a fresh idle snapshot.
      await expect.poll(async () => {
        await open(page, "c", taskId);
        await page.waitForTimeout(250);
        return (await state(page, "c")) === "open" && ((await frames(page, "c"))[0]?.meta as { status?: string } | undefined)?.status === "idle";
      }).toBe(true);

      // AC-10: deleting the task ends the process and tells the attached clients.
      await cleanupTask(request, taskId);
      await expect.poll(async () => (await frames(page, "c")).some((f) => f.type === "status" && (f.meta as { status?: string }).status === "ended")).toBe(true);
    } finally {
      await taskViewOf(request, "terminal").catch(() => undefined);
      await cleanupTask(request, taskId);
      await cleanupCwd(cwd);
    }
  });

  // @covers FR-01.86
  test("refusals: untrusted folder and unknown task", async ({ page, request }) => {
    const cwd = await makeTaskCwd("chat-engine-untrusted-");
    const taskId = await createTask(request, cwd, "Chat untrusted");
    try {
      await taskViewOf(request, "chat");
      await page.goto(serverOrigin());
      await open(page, "u", taskId); // AC-9: a folder Claude was not trusted in refuses the upgrade
      await expect.poll(() => state(page, "u")).toBe("closed");
      await open(page, "x", "00000000-0000-4000-8000-000000000000");
      await expect.poll(() => state(page, "x")).toBe("closed");
    } finally {
      await taskViewOf(request, "terminal").catch(() => undefined);
      await cleanupTask(request, taskId);
      await cleanupCwd(cwd);
    }
  });
});
