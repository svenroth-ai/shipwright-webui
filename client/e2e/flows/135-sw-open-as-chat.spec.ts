/*
 * 135-sw-open-as-chat.spec.ts — a Shipwright 2.0 change with "Open tasks as" on Terminal
 * (FR-01.86). Real browser and server, a stub `sw.py`: the page says that the change is
 * talked to in the chat, "Open as chat" mounts the chat with its message field, and the
 * server serves the chat of the change only. Nothing is sent, so no client is started.
 * The page opens on the server's own origin, as in chat-pane.spec.ts (E-23).
 */
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";

const SESSION = "5f0d6c1e-2222-4333-8444-955556666777";
const serverBase = () => `http://127.0.0.1:${process.env.PORT ?? "3847"}`;

test.describe("A Shipwright 2.0 change in terminal view opens as chat", () => {
  let repo = "";
  let projectId = "";

  test.beforeEach(async ({ request }) => {
    repo = await makeTaskCwd("iterate-e2e-sw-open-chat-");
    const row = { id: "invented-change", intent: "Invented intent", next_step: "implement", reason: null, stop: null, open_decisions: null, delivery: null, unavailable: null };
    const one = { schema_version: 1, ...row, client: "claude", session_id: SESSION, worktree: repo, run_active: false, steps: [{ time: "2026-01-01T10:00:00Z", step: "start", result: "created" }], reviews: [] };
    await fs.writeFile(path.join(repo, "sw.py"), [
      "import sys",
      `if sys.argv[1] == "status" and len(sys.argv) > 3: print(${JSON.stringify(JSON.stringify(one))})`,
      `elif sys.argv[1] == "status": print(${JSON.stringify(JSON.stringify({ schema_version: 1, changes: [row] }))})`,
      'else: print("{}")',
      "",
    ].join("\n"));
    const res = await request.post("/api/projects", { data: { name: "Open Chat Repo", path: repo, profile: "custom" } });
    projectId = ((await res.json()) as { data: { id: string } }).data.id;
    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    await request.put("/api/settings", { data: { taskView: "terminal" } });
  });

  test.afterEach(async ({ request }) => {
    if (projectId) await request.delete(`/api/projects/${projectId}`);
    await cleanupCwd(repo);
  });

  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    // @covers FR-01.86
    test(`offers the chat and opens it at ${width} px`, async ({ page, request }) => {
      await page.setViewportSize({ width, height });
      const url = `${serverBase()}/tasks/${encodeURIComponent(`sw:${projectId}:invented-change`)}`;
      await page.goto(url);
      const offer = page.getByTestId("sw-chat-offer");
      await expect(offer).toContainText("This change is talked to in the chat.", { timeout: 30_000 });
      await expect(page.getByTestId("mission-activity-feed")).toContainText("Start: created");
      await expect(page.getByTestId("chat-composer")).toHaveCount(0);
      await page.screenshot({ path: `../.shipwright/runtime/open-as-chat-offer-${width}.png` });

      const socket = page.waitForEvent("websocket", (ws) => ws.url().includes("/api/chat/"));
      await page.getByRole("button", { name: "Open as chat" }).click();
      const frame = await (await socket).waitForEvent("framereceived");
      expect(String(frame.payload)).not.toContain('"type":"error"');
      await expect(page.getByTestId("chat-composer")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("chat-connecting")).toHaveCount(0);
      await expect(page.getByTestId("chat-problem")).toHaveCount(0);
      await page.screenshot({ path: `../.shipwright/runtime/open-as-chat-opened-${width}.png` });

      const settings = (await (await request.get("/api/settings")).json()) as { data: { taskView?: string } };
      expect(settings.data.taskView).toBe("terminal");
      const other = await request.post("/api/chat/5f0d6c1e-0000-4000-8000-000000000000/older", { headers: { origin: serverBase() } });
      expect(await other.json()).toEqual({ error: "chat_disabled" });

      await page.goto(serverBase());
      await page.goto(url);
      await expect(offer).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("chat-composer")).toHaveCount(0);
    });
  }
});
