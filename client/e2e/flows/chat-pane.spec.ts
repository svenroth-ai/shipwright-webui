/*
 * chat-pane.spec.ts — the chat screen in a real browser on the isolated production stack
 * (FR-01.86; AC-1..AC-13, E-23, E-24). The CLI is the scripted stand-in fake-claude.mjs.
 *
 * E-23: the harness serves the client from a second port, and the server (loopback profile) accepts
 * only its own port as an origin for an operator route, so a socket opened from the harness page is
 * refused with 403 at the handshake (observed). The pages here therefore open on the server's own
 * origin, which is what production is; the socket, the refusal probe and the upload go from there.
 */
import { assertHomeIsUnderTemp } from "../helpers/leads-home-guard";
import { cleanupCwd, cleanupTask, createTask, makeTaskCwd } from "../helpers/task-fixture";
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expectActionsInBar } from "../helpers/chat-composer";

const serverBase = () => `http://127.0.0.1:${process.env.PORT ?? "3847"}`;
const SCREENS = path.resolve(process.cwd(), "..", ".shipwright", "runs", "iterate-2026-12-19-chat-ui", "screens");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==", "base64");

const setView = async (request: APIRequestContext, value: string) => {
  expect((await request.put("/api/settings", { data: { taskView: value } })).ok()).toBe(true);
};
async function trustFolder(cwd: string): Promise<void> {
  assertHomeIsUnderTemp(undefined, undefined, "the Claude trust file");
  const real = await fs.realpath(cwd);
  const file = path.join(os.homedir(), ".claude.json");
  let existing: { projects?: Record<string, unknown> } = {};
  try {
    existing = JSON.parse(await fs.readFile(file, "utf8")) as typeof existing;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(`refusing to overwrite ${file}`);
  }
  existing.projects = { ...existing.projects, [real]: { hasTrustDialogAccepted: true } };
  await fs.writeFile(file, JSON.stringify(existing), "utf8");
}
async function withTask(request: APIRequestContext, title: string, trusted: boolean, body: (taskId: string, cwd: string) => Promise<void>) {
  const cwd = await makeTaskCwd("chat-pane-");
  const taskId = await createTask(request, cwd, title);
  try {
    if (trusted) await trustFolder(cwd);
    await setView(request, "chat");
    await body(taskId, cwd);
  } finally {
    await setView(request, "terminal").catch(() => undefined);
    await cleanupTask(request, taskId);
    await cleanupCwd(cwd);
  }
}
const say = async (page: Page, text: string) => {
  await page.getByTestId("chat-input").fill(text);
  await page.getByTestId("chat-send").click();
};
const turns = (page: Page, n: number) => expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle").then(() => expect(page.getByTestId("chat-user")).toHaveCount(n));
const noOverflow = async (page: Page) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
};
const shot = async (page: Page, name: string) => {
  await fs.mkdir(SCREENS, { recursive: true });
  const w = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: path.join(SCREENS, `${name}-${w}.png`) });
};
const open = async (page: Page, taskId: string) => {
  await page.goto(`${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-pane")).toBeVisible();
  await expect(page.getByTestId("chat-send")).toBeDisabled(); // empty field; also proves the pane mounted
};

test.describe("chat pane", () => {
  // @covers FR-01.86
  test("empty chat retains prelaunch choices on mobile navigation and reload", { tag:["@FR-01.86"] }, async ({page,request}, info) => {
    await page.setViewportSize({width:390,height:844});
    await withTask(request,"Empty prelaunch draft",true,async id=>{
      await open(page,id);
      await page.getByTestId("chat-chip-model").click();
      await page.getByRole("menuitem",{name:/Haiku/i}).click();
      await page.getByTestId("chat-chip-mode").click();
      await page.getByRole("menuitem",{name:/Plan mode/i}).click();
      await page.goto("about:blank");
      await open(page,id);
      await page.reload();
      await expect(page.getByTestId("chat-chip-model")).toHaveAttribute("aria-label",/Haiku/i);
      await expect(page.getByTestId("chat-chip-mode")).toHaveAttribute("aria-label",/Plan mode/i);
      await expect(page.getByTestId("chat-user")).toHaveCount(0);
      await page.screenshot({path:info.outputPath("prelaunch.png")});
    });
  });

  test("another tab cannot silently replay prelaunch settings or grant permissions", { tag:["@FR-01.86"] }, async ({page,request,context},info)=>{
    await withTask(request,"Two synthetic chat tabs",true,async id=>{
      await open(page,id);
      await page.getByTestId("chat-chip-mode").click();
      await page.getByRole("menuitem",{name:/Plan mode/i}).click();
      await expect(page.getByTestId("chat-chip-mode")).toHaveAttribute("aria-label",/Plan mode/i);
      await page.getByTestId("chat-input").fill("Keep this separate draft");
      const other=await context.newPage();
      try {
        await open(other,id);
        await expect(other.getByTestId("chat-chip-mode")).toHaveAttribute("aria-label",/Plan mode/i);
        await other.getByTestId("chat-chip-mode").click();
        await other.getByRole("menuitem",{name:/Ask before edits/i}).click();
        await expect(page.getByTestId("chat-chip-mode")).toHaveAttribute("aria-label",/Ask before edits/i);
        await expect(page.getByTestId("chat-choice-unconfirmed")).toBeVisible();
        await expect(page.getByTestId("chat-send")).toBeDisabled();
        await expect(page.getByTestId("chat-input")).toHaveValue("Keep this separate draft");
        await expect(other.getByTestId("chat-chip-mode")).toHaveAttribute("aria-label",/Ask before edits/i);
        await expect(other.getByTestId("chat-user")).toHaveCount(0);
        await page.screenshot({path:info.outputPath("cross-tab-choice.png")});
        await page.getByRole("button",{name:"Use current"}).click();
        await expect(page.getByTestId("chat-send")).toBeEnabled();
        await expect(page.getByTestId("chat-user")).toHaveCount(0);
      } finally {await other.close();}
    });
  });


  // @covers FR-01.86
  test("a conversation: reply with code and copy, activity line, permission card, question card", async ({ page, request }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(test.info().project.name === "mobile-chromium" ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    await withTask(request, "Chat pane e2e", true, async (taskId) => {
      await open(page, taskId);
      await expect(page.locator("textarea")).toHaveCount(1);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });

      await say(page, "code");
      await expect(page.getByTestId("chat-text").first()).toContainText("adds two numbers", { timeout: 20_000 });
      await expect(page.getByTestId("chat-code-copy")).toBeVisible();
      await expect(page.getByTestId("chat-code-lang")).toHaveText("ts"); // one block, header row inside
      const head = await page.locator(".chat-code-head").boundingBox();
      const pre = await page.locator(".chat-codeblock > pre").boundingBox();
      expect(head && pre && Math.abs(head.y + head.height - pre.y) <= 2).toBe(true); // the code starts right under the header
      // composer: the field on row 1; plus, chips and send on row 2
      await expectActionsInBar(page, "chat-send");
      if (test.info().project.name === "mobile-chromium") {
        await expect(page.getByTestId("chat-chip-mode").locator(".chat-chip-short")).toBeVisible();
        await expect(page.getByTestId("chat-chip-mode").locator(".chat-chip-full")).toBeHidden();
      }
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
      await page.getByTestId("chat-code-copy").click();
      await expect(page.getByTestId("chat-code-copy")).toHaveAttribute("data-state", /copied|failed/);
      await turns(page, 1);

      // permission card: allow, then a muted activity line with the outcome
      await say(page, "write");
      await expect(page.getByTestId("chat-permission-card")).toBeVisible({ timeout: 20_000 });
      await shot(page, "permission");
      await page.getByTestId("chat-permission-allow").click();
      await expect(page.getByTestId("chat-permission-card")).toHaveCount(0);
      await expect(page.getByTestId("chat-text").last()).toContainText("written", { timeout: 20_000 });
      const act = page.getByTestId("chat-activity").first();
      await expect(act).toContainText("Edited 1 file"); // several items in the group: the tools stay summarised ...
      await expect(act).toContainText("Allowed: Wrote hello.txt"); // ... and the decision is named in the one line (R-9)
      await act.getByRole("button").first().click();
      await expect(page.getByTestId("chat-step").first()).toBeVisible();
      await shot(page, "activity");
      await shot(page, "activity-decision");
      await noOverflow(page);

      // question card: pick an option
      await say(page, "ask");
      await expect(page.getByTestId("chat-question-card")).toBeVisible({ timeout: 20_000 });
      await shot(page, "question");
      await page.getByTestId("chat-question-card").getByText("Green").click();
      await page.getByTestId("chat-question-send").click();
      await expect(page.getByTestId("chat-text").last()).toContainText("Green", { timeout: 20_000 });
      await turns(page, 3);
      await shot(page, "conversation");
      await noOverflow(page);
    });
  });

  // @covers FR-01.86
  test("deny, plan approval, stop a long turn, and a message typed while it runs", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTask(request, "Chat pane deny", true, async (taskId) => {
      await open(page, taskId);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "write");
      await expect(page.getByTestId("chat-permission-card")).toBeVisible({ timeout: 20_000 });
      await page.getByTestId("chat-permission-deny").click();
      await expect(page.getByTestId("chat-text").last()).toContainText("denied", { timeout: 20_000 });
      await say(page, "plan");
      await expect(page.getByTestId("chat-plan-card")).toBeVisible({ timeout: 20_000 });
      await page.getByTestId("chat-plan-approve").click();
      await expect(page.getByTestId("chat-text").last()).toContainText("plan approved", { timeout: 20_000 });
      await say(page, "long");
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "running", { timeout: 20_000 });
      await say(page, "hello"); // typed during the run: accepted (the waiting mark itself is covered by the unit tests; the stand-in echoes at once)
      await expect(page.getByTestId("chat-user")).toHaveCount(4);
      await page.getByTestId("chat-stop").click();
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle", { timeout: 30_000 });
      await expect(page.getByTestId("chat-stop")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("mode and model chosen before the first message reach the process; an image is attached", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTask(request, "Chat pane start values", true, async (taskId) => {
      await open(page, taskId);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await page.getByTestId("chat-chip-mode").click();
      await page.getByTestId("chat-menu-mode-item").filter({ hasText: "Plan mode" }).click();
      await expect(page.getByTestId("chat-chip-mode")).toContainText("Plan mode");
      await page.getByTestId("chat-chip-model").click();
      await page.getByTestId("chat-menu-model-item").filter({ hasText: "Sonnet" }).click();
      await expect(page.getByTestId("chat-chip-model")).toContainText("Sonnet");
      await page.getByTestId("chat-file-input").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: PNG });
      await expect(page.getByTestId("chat-thumbs")).toBeVisible({ timeout: 15_000 });
      await say(page, "argv");
      await expect(page.getByTestId("chat-image-marker").or(page.locator(".chat-thumbs-sent img")).first()).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("chat-text").last()).toContainText("--permission-mode", { timeout: 20_000 });
      const text = await page.getByTestId("chat-text").last().innerText();
      expect(text).toContain("plan");
      expect(text).toContain("--model");
    });
  });

  // @covers FR-01.86
  test("an untrusted folder is refused in words; the default setting shows no chat", async ({ page, request }) => {
    await withTask(request, "Chat pane untrusted", false, async (taskId) => {
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await expect(page.getByTestId("chat-refusal")).toContainText("trust", { timeout: 15_000 });
      await expect(page.getByTestId("chat-retry")).toBeVisible();
      await setView(request, "terminal");
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await expect(page.getByTestId("task-detail-terminal")).toBeAttached({ timeout: 15_000 });
      await expect(page.getByTestId("chat-pane")).toHaveCount(0);
      await expect(page.locator("textarea")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("a pending card survives a reload and a decision in one page clears the other page", async ({ page, request, context }) => {
    test.setTimeout(120_000);
    await withTask(request, "Chat pane two pages", true, async (taskId) => {
      await open(page, taskId);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "write");
      await expect(page.getByTestId("chat-permission-card")).toBeVisible({ timeout: 20_000 });
      await page.reload();
      await expect(page.getByTestId("chat-permission-card")).toBeVisible({ timeout: 20_000 });
      const other = await context.newPage();
      await other.goto(`${serverBase()}/tasks/${taskId}`);
      await expect(other.getByTestId("chat-permission-card")).toBeVisible({ timeout: 20_000 });
      await other.getByTestId("chat-permission-allow").click();
      await expect(page.getByTestId("chat-permission-card")).toHaveCount(0, { timeout: 20_000 });
      await other.close();
    });
  });

  // @covers FR-01.86
  test("stop from the header menu ends the chat and a new message starts a fresh one (E-24)", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTask(request, "Chat pane stop", true, async (taskId) => {
      await open(page, taskId);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await expect(page.getByTestId("chat-text").last()).toContainText("Hello from the stand-in", { timeout: 20_000 });
      await page.getByTestId("task-detail-menu-trigger").click();
      await page.getByText("Stop chat session").click();
      await expect(page.getByTestId("chat-ended")).toContainText(/stopped/i, { timeout: 20_000 });
      // The server closes the socket on a stop and the page reconnects; the fresh session's snapshot (the earlier conversation, read back from the session file) marks it ready again.
      // Sending before that races the close and ends in "Not connected" (seen once on the phone project).
      await expect(page.getByTestId("chat-user")).toHaveCount(1, { timeout: 20_000 });
      await expect(page.getByText("The earlier conversation could not be loaded.")).toHaveCount(0); // a timeout of the read must fail here as a timeout
      await expect(page.getByTestId("chat-disconnected")).toHaveCount(0, { timeout: 20_000 });
      // The page may reconnect in the very moment of the send: that send is refused with "Not connected" and the text stays in the field. Then wait for the
      // connection and send again; what the test proves (two bubbles, a fresh session, the stand-in's reply) is unchanged.
      for (let attempt = 0; attempt < 4; attempt++) {
        await say(page, "hello");
        // Delivered when the second bubble shows. Not delivered (refused with "Not connected", or lost to the socket that was closing): the count stays 1.
        const delivered = await expect.poll(async () => page.getByTestId("chat-user").count(), { timeout: 8_000 }).toBe(2).then(() => true, () => false);
        if (delivered) break;
        await expect(page.getByTestId("chat-disconnected")).toHaveCount(0, { timeout: 20_000 });
        await expect(page.getByTestId("chat-input")).toBeEnabled();
        await page.waitForTimeout(500);
      }
      await expect(page.getByTestId("chat-ended")).toHaveCount(0, { timeout: 20_000 });
      await expect(page.getByTestId("chat-user")).toHaveCount(2, { timeout: 20_000 });
      await expect(page.getByTestId("chat-text").last()).toContainText("Hello from the stand-in", { timeout: 20_000 });
    });
  });

  // @covers FR-01.86
  test("the pane stays inside the viewport and holds the bottom while replies arrive", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTask(request, "Chat pane layout", true, async (taskId) => {
      await open(page, taskId);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      for (let i = 0; i < 3; i++) { await say(page, "code"); await expect(page.getByTestId("chat-send")).toBeDisabled({ timeout: 20_000 }); await expect(page.getByTestId("chat-user")).toHaveCount(i + 1); await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle", { timeout: 20_000 }); }
      await noOverflow(page);
      const atBottom = () => page.getByTestId("chat-feed").evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight < 80);
      await expect.poll(atBottom).toBe(true);
      await shot(page, "pane");
    });
  });

  // @covers FR-01.86
  test("Default after Sonnet, before the first message: the process starts without a model argument (E-17)", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTask(request, "Chat pane default model", true, async (taskId) => {
      await open(page, taskId);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await page.getByTestId("chat-chip-model").click();
      await page.getByTestId("chat-menu-model-item").filter({ hasText: "Sonnet" }).click();
      await expect(page.getByTestId("chat-chip-model")).toContainText("Sonnet");
      await page.getByTestId("chat-chip-model").click();
      await expect(page.getByTestId("chat-menu-model-item").filter({ hasText: "Default" })).not.toHaveAttribute("data-disabled", "");
      await page.getByTestId("chat-menu-model-item").filter({ hasText: "Default" }).click();
      // the pill names what Default stands for once the CLI listed its models (O-3), else it says Default
      await expect(page.getByTestId("chat-chip-model")).toContainText(/Default|Opus 5\.5/);
      await expect(page.getByTestId("chat-chip-model")).not.toContainText("Sonnet");
      await say(page, "argv");
      await expect(page.getByTestId("chat-text").last()).toContainText("--permission-mode", { timeout: 20_000 });
      expect(await page.getByTestId("chat-text").last().innerText()).not.toContain("--model");
    });
  });

  // @covers FR-01.86
  test("in chat mode the header offers Start, never Launch or Resume, and the chat still starts", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTask(request, "Chat pane header buttons", true, async (taskId) => {
      await open(page, taskId);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      const start = page.getByTestId("cta-start-task");
      await expect(start).toBeVisible();
      await expect(start).toBeEnabled();
      await expect(start).toHaveText("Start");
      await expect(page.getByTestId("cta-launch-in-terminal")).toHaveCount(0);
      await say(page, "hello");
      await expect(page.getByTestId("chat-text").last()).toContainText("Hello from the stand-in", { timeout: 20_000 });
      await expect(page.getByTestId("cta-launch-in-terminal")).toHaveCount(0);
      await expect(page.getByTestId("cta-copy-resume-command")).toHaveCount(0);
      await expect(page.getByTestId("embedded-terminal")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("a long reply streams while another tab is shown; coming back lands at the bottom (E-19)", async ({ page, request }) => {
    test.setTimeout(120_000);
    const phone = test.info().project.name === "mobile-chromium";
    // Unit 3c: on a wide desktop the Mission tab SHOWS the chat. A tablet-wide window opens the Mission tab on its Overview panel, which still hides it.
    if (!phone) await page.setViewportSize({ width: 900, height: 700 });
    await withTask(request, "Chat pane tab switch", true, async (taskId) => {
      await open(page, taskId);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      for (let i = 0; i < 2; i++) { await say(page, "code"); await expect(page.getByTestId("chat-user")).toHaveCount(i + 1); await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle", { timeout: 20_000 }); }
      const atBottom = () => page.getByTestId("chat-feed").evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight < 80);
      await expect.poll(atBottom).toBe(true);
      await say(page, "long");
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "running", { timeout: 20_000 });
      await page.getByTestId("mission-tab-mission").click(); // the chat is hidden while the reply streams (phone: the Mission tab; tablet width: its Overview panel)
      await expect(page.getByTestId("chat-pane")).toBeHidden();
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle", { timeout: 30_000 }); // the reply finished while hidden
      await page.getByTestId(phone ? "pane-tab-terminal" : "mission-tab-files").click();
      await expect(page.getByTestId("chat-pane")).toBeVisible();
      await expect(page.getByTestId("chat-text").last()).toContainText("399", { timeout: 30_000 });
      await expect.poll(atBottom, { timeout: 10_000 }).toBe(true);
    });
  });
});
