/*
 * chat-step-detail.spec.ts — the detail of one step: in the panel beside the chat where there is one, else in
 * place under the line (FR-01.86). The CLI is the scripted stand-in fake-claude.mjs (prompts `team`, `big`; the title
 * "[slow-team]" keeps the team's agent running
 * long enough to use its entry at both places).
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";

import { idle, openTracked, say, serverBase, setView, showFiles, showMission, trustFolder, withChatTask } from "../helpers/chat-task";
import { cleanupCwd, cleanupTask, makeTaskCwd } from "../helpers/task-fixture";

const phone = (): boolean => test.info().project.name === "mobile-chromium";
const desktop = (): boolean => test.info().project.name === "chromium";
const SHOTS = process.env.CHAT_SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${test.info().project.name}.png`) }); };

async function open(page: Page, taskId: string): Promise<void> {
  if (test.info().project.name !== "tablet-touch") await page.setViewportSize(phone() ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await openTracked(page, `${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
}
/** Stores the appearance setting and reloads, so the whole chat resolves it. */
const appearance = async (page: Page, value: "light" | "dark") => {
  await page.evaluate((v) => window.localStorage.setItem("shipwright.terminal.appearance", v), value);
  await page.reload();
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
};
const openGroup = async (page: Page) => {
  const line = page.getByTestId("chat-activity").first().locator(".chat-act-line");
  if ((await line.getAttribute("aria-expanded")) !== "true") await line.click();
};
const stepLine = (page: Page, text: string) => page.getByTestId("chat-step").filter({ hasText: text }).locator(".chat-step-btn");
const detail = (page: Page) => page.getByTestId("chat-step-detail");
const inPanel = (page: Page) => page.getByTestId("chat-step-host").filter({ visible: true }).getByTestId("chat-step-detail");
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.describe("chat step detail", () => {
  // @covers FR-01.86
  test("the strip opens a running agent's step; its result arrives while selected; a shell command in the same group", async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat step team", true, async (taskId) => {
      // The strip opens the step only while the Agents window does not know the agent: keep its list unread.
      await page.route("**/session-info*", (route) => route.abort());
      await open(page, taskId);
      await say(page, "team");
      await expect(page.getByTestId("chat-running-agent")).toBeVisible({ timeout: 20_000 });
      await shot(page, "strip");
      await page.getByTestId("chat-running-agent").getByTestId("chat-running-open").click();
      await expect(detail(page)).toHaveCount(1);
      if (desktop()) await openGroup(page); // beside the panel the line stays closed (chat-unknown-lines.spec.ts)
      if (desktop()) await expect(inPanel(page)).toBeVisible();
      else await expect(page.getByTestId("chat-feed").getByTestId("chat-step-detail")).toBeVisible();
      await expect(page.getByTestId("chat-step-state")).toHaveText("Running");
      await expect(page.getByTestId("chat-agent-task")).toHaveText("Read the readme and report.");
      await expect(page.getByTestId("chat-agent-recent")).toContainText("Read README.md");
      await expect(page.getByTestId("chat-activity").first().getByTestId("chat-step")).toHaveCount(2); // one group
      await shot(page, "agent-running");
      await idle(page);
      await expect(page.getByTestId("chat-step-state")).toHaveText("Done");
      await expect(page.getByTestId("chat-task-result").locator("h2")).toHaveText("Findings");
      await shot(page, "agent-detail");

      await stepLine(page, "Dev server").click();
      await expect(page.getByTestId("chat-step-input")).toContainText("npm run dev");
      await expect(page.getByTestId("chat-step-output")).toHaveText("Started in the background");
      await expect(detail(page).getByRole("button", { name: "Copy code" })).toBeVisible();
      await expect(stepLine(page, "Dev server")).toHaveAttribute("aria-current", "true");
      await noOverflow(page);
      await shot(page, "shell-detail");

      await page.getByTestId("chat-step-close").click();
      await expect(detail(page)).toHaveCount(0);
      await expect(stepLine(page, "Dev server")).toBeFocused();
    });
  });

  // @covers FR-01.86
  test("the running agent above the message field opens the Agents window on that agent, at every width and place, and gets the focus back", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat agent window [slow-team]", true, async (taskId) => {
      // The list as the window holds it when an agent has just started: everything real, the agent not in it yet.
      // Without this, whether an earlier scan already saw the agent is a matter of timing.
      // Only a request made after the click gets the real list.
      let clicked = false;
      let afterClick = 0;
      let lastRead = Date.now();
      await page.route("**/session-info*", async (route) => {
        const hide = !clicked;
        lastRead = Date.now();
        if (clicked) afterClick += 1;
        const response = await route.fetch();
        const body = (await response.json()) as { status: string; info?: { subagents: unknown[] } };
        if (hide && body.info) body.info.subagents = [];
        await route.fulfill({ response, json: body });
      });
      await open(page, taskId);
      await say(page, "team");
      const entry = page.getByTestId("chat-running-agent").getByTestId("chat-running-open");
      await expect(entry).toBeVisible({ timeout: 20_000 });
      const win = page.getByTestId("agents-window");
      const throughEntry = async (name: string) => {
        await entry.click();
        await expect(win).toBeVisible();
        const detailView = win.getByTestId("agent-detail");
        await expect(detailView).toHaveAttribute("data-agent-id", "agentteam1");
        await expect(detailView).toBeVisible(); // on a narrow screen the window lands on the detail, not on the list
        await expect(page.getByTestId("chat-step-detail")).toHaveCount(0); // the window instead of the step, not both
        const close = win.getByTestId("agents-close");
        await expect(close).toBeInViewport({ ratio: 1 });
        const box = (await win.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
        await noOverflow(page);
        await page.waitForTimeout(400); // the entrance fade, for the picture only
        await shot(page, name);
        if (desktop()) await page.keyboard.press("Escape");
        else await close.click();
        await expect(win).toBeHidden();
        await expect(entry).toBeFocused();
      };
      // The task turning active rescans by itself: let that happen first, so the count below is the click's alone.
      await expect(page.getByText("In progress", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
      // ...and until no read has arrived for a moment, so a late one of those cannot be counted as the click's.
      await expect.poll(() => Date.now() - lastRead, { timeout: 20_000 }).toBeGreaterThan(1500);
      clicked = true; // no reload: only a scan made from here on can know the agent
      await throughEntry("agent-window-files"); // the first click
      expect(afterClick).toBe(1); // the click's own scan; opening the window on it asked for no second one
      // The phone layout (also a tablet held upright) shows no chat on its Mission tab: the activity feed stands there.
      if (phone()) return void (await page.unrouteAll({ behavior: "ignoreErrors" }));
      if (test.info().project.name === "tablet-touch") await page.setViewportSize({ width: 1180, height: 820 }); // turned: Mission holds the chat
      await showMission(page);
      await throughEntry("agent-window-mission");
      await page.unrouteAll({ behavior: "ignoreErrors" });
    });
  });

  // @covers FR-01.86
  test("on the desktop the detail is on the right in both tabs and follows the chat; elsewhere it is in place", async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat step panel", true, async (taskId) => {
      await open(page, taskId);
      await appearance(page, "light");
      await say(page, "team");
      await idle(page);
      await openGroup(page);
      await stepLine(page, "Dev server").click();
      if (!desktop()) {
        await expect(page.getByTestId("chat-feed").getByTestId("chat-step-detail")).toBeVisible();
        await expect(page.getByTestId("chat-step-host")).toHaveCount(0);
        await noOverflow(page);
        await shot(page, "in-place");
        return;
      }
      await expect(inPanel(page)).toBeVisible();
      await expect(page.getByTestId("chat-feed").getByTestId("chat-step-detail")).toHaveCount(0);
      await shot(page, "panel-files-light");
      await showMission(page);
      await expect(inPanel(page)).toBeVisible();
      await expect(detail(page)).toHaveCount(1);
      await shot(page, "panel-mission-light");
      await appearance(page, "dark"); // the chat's one appearance setting; a reload starts the page afresh
      await showFiles(page);
      await openGroup(page);
      await stepLine(page, "Dev server").click();
      await expect(inPanel(page).locator("xpath=..")).toHaveAttribute("data-chat-appearance", "dark");
      await shot(page, "panel-files-dark");
      await showMission(page);
      await expect(inPanel(page)).toBeVisible();
      await shot(page, "panel-mission-dark");
      await showFiles(page);
      await expect(inPanel(page)).toBeVisible();

      // A collapsed panel opens for the detail and closes again afterwards.
      await page.getByTestId("chat-step-close").click();
      await page.getByTestId("ft-side-collapse").click();
      const card = page.getByTestId("pane-right");
      await expect(card).toHaveAttribute("data-collapsed", "true");
      await stepLine(page, "Dev server").click();
      await expect(inPanel(page)).toBeVisible();
      await expect(card).not.toHaveAttribute("data-collapsed", "true");
      await page.getByTestId("chat-step-close").click();
      await expect(card).toHaveAttribute("data-collapsed", "true");
    });
  });
});

/** A desktop task with one finished shell step, its group open. */
async function shellStep(page: Page, taskId: string) {
  await open(page, taskId);
  await say(page, "shell");
  await idle(page);
  await openGroup(page);
}
const line = (page: Page) => stepLine(page, "Dev server");
const inFeed = (page: Page) => page.getByTestId("chat-feed").getByTestId("chat-step-detail");

test.describe("where the detail goes", () => {
  // @covers FR-01.86
  test("in the enlarged chat the step opens in place", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.skip(!desktop(), "the chat is enlarged with a mouse here");
    test.setTimeout(90_000);
    await withChatTask(request, "Chat step enlarged", true, async (taskId) => {
      await shellStep(page, taskId);
      await page.getByTestId("terminal-maximize").click();
      await line(page).click();
      await expect(inFeed(page)).toBeVisible();
      await expect(page.getByTestId("chat-step-host")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("a collapsed panel on the Mission tab opens for the step, and closes again with the focus back on it", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.skip(!desktop(), "the collapsible panel is a desktop one");
    test.setTimeout(90_000);
    await withChatTask(request, "Chat step mission rail", true, async (taskId) => {
      await shellStep(page, taskId);
      await showMission(page);
      await page.getByTestId("mission-side-collapse").click();
      await expect(page.getByTestId("mission-side-expand")).toBeVisible();
      await openGroup(page);
      await line(page).click();
      await expect(page.getByTestId("mission-side-body-viewer").getByTestId("chat-step-detail")).toBeVisible();
      await page.getByTestId("chat-step-close").click();
      await expect(page.getByTestId("mission-side-expand")).toBeVisible();
      await expect(line(page)).toBeFocused();
    });
  });

  // @covers FR-01.86
  test("collapsing the panel or leaving its Viewer ends the selection; asking again brings it back", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.skip(!desktop(), "the collapsible panel is a desktop one");
    test.setTimeout(90_000);
    await withChatTask(request, "Chat step ends", true, async (taskId) => {
      await shellStep(page, taskId);
      const card = page.getByTestId("pane-right");
      const strip = page.getByTestId("chat-running-open");
      const ended = async () => {
        await expect(detail(page)).toHaveCount(0);
        await expect(line(page)).not.toHaveAttribute("aria-current", "true");
      };
      await strip.click();
      await expect(inPanel(page)).toBeVisible();
      await page.getByTestId("ft-side-collapse").click();
      await ended();
      await expect(card).toHaveAttribute("data-collapsed", "true");
      await strip.click();
      await expect(inPanel(page)).toBeVisible();
      await expect(card).not.toHaveAttribute("data-collapsed", "true");

      await page.getByTestId("ft-side-seg-info").click();
      await ended();
      await expect(page.getByTestId("ft-side-body-info")).toBeVisible();
      await line(page).click();
      await expect(inPanel(page)).toBeVisible();
    });
  });

  // @covers FR-01.86
  test("closing the detail returns the Viewer to what it showed before; opening a file ends the selection", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.skip(!desktop(), "the file column is a desktop one");
    test.setTimeout(120_000);
    const cwd = await makeTaskCwd("chat-step-files-");
    let projectId = "";
    let taskId = "";
    try {
      await fs.writeFile(path.join(cwd, "notes.md"), "Body of the notes file\n", "utf8");
      const project = (await (await request.post("/api/projects", { data: { name: "chat-step-files", path: cwd, color: "#4f46e5" } })).json()) as { data?: { id: string }; id?: string };
      projectId = project.data?.id ?? project.id!;
      const task = (await (await request.post("/api/external/tasks", { data: { title: "Chat step file", cwd, projectId } })).json()) as { task: { taskId: string } };
      taskId = task.task.taskId;
      await trustFolder(cwd);
      await setView(request, "chat");
      await shellStep(page, taskId);

      // It showed Info before: Info is back.
      await expect(page.getByTestId("ft-side-body-info")).toBeVisible();
      await line(page).click();
      await expect(inPanel(page)).toBeVisible();
      await page.getByTestId("chat-step-close").click();
      await expect(page.getByTestId("ft-side-body-info")).toBeVisible();
      await expect(line(page)).toBeFocused();

      // A file opened while the step is selected ends the selection.
      await line(page).click();
      await expect(inPanel(page)).toBeVisible();
      await page.getByTestId("folder-tree-row-notes.md").click();
      await expect(detail(page)).toHaveCount(0);
      await expect(line(page)).not.toHaveAttribute("aria-current", "true");
      await expect(page.getByTestId("ft-side-body-viewer").getByText("Body of the notes file")).toBeVisible();

      // It showed the file before: the file is back.
      await line(page).click();
      await expect(inPanel(page)).toBeVisible();
      await expect(page.getByText("Body of the notes file")).toBeHidden();
      await page.getByTestId("chat-step-close").click();
      await expect(page.getByText("Body of the notes file")).toBeVisible();
      await expect(line(page)).toBeFocused();
    } finally {
      await setView(request, "terminal").catch(() => undefined);
      await cleanupTask(request, taskId);
      if (projectId) await request.delete(`/api/projects/${encodeURIComponent(projectId)}`).catch(() => undefined);
      await cleanupCwd(cwd);
    }
  });

  // @covers FR-01.86
  test("the selection moves with the chat from Files & Chat to Mission and back", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.skip(!desktop(), "both tabs have the panel on a desktop");
    test.setTimeout(90_000);
    await withChatTask(request, "Chat step moves", true, async (taskId) => {
      await shellStep(page, taskId);
      await line(page).click();
      const files = page.getByTestId("ft-side-body-viewer").getByTestId("chat-step-detail");
      const mission = page.getByTestId("mission-side-body-viewer").getByTestId("chat-step-detail");
      await expect(files).toBeVisible();
      await showMission(page);
      await expect(mission).toBeVisible();
      await expect(files).toHaveCount(0);
      await expect(line(page)).toHaveAttribute("aria-current", "true");
      await showFiles(page);
      await expect(files).toBeVisible();
      await expect(mission).toHaveCount(0);
      await expect(detail(page)).toHaveCount(1);
    });
  });

  // @covers FR-01.86
  test("on a tablet in landscape the detail is in the panel beside the chat", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.skip(test.info().project.name !== "tablet-touch", "touch tablet only");
    test.setTimeout(90_000);
    await withChatTask(request, "Chat step landscape", true, async (taskId) => {
      await page.setViewportSize({ width: 1180, height: 820 });
      await shellStep(page, taskId);
      await line(page).click();
      await expect(inPanel(page)).toBeVisible();
      await expect(inFeed(page)).toHaveCount(0);
      await noOverflow(page);
      await shot(page, "tablet-landscape-panel");
    });
  });

  // @covers FR-01.86
  test("Stop is 28 by 28 px with its square; the Cancel start text form is wider", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    const size = async () => (await page.getByTestId("chat-stop").boundingBox())!;
    await withChatTask(request, "Chat stop size", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "step");
      await expect(page.getByTestId("chat-stop")).toBeVisible({ timeout: 20_000 });
      expect(Math.abs((await size()).width - 28)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((await size()).height - 28)).toBeLessThanOrEqual(0.5);
    });
    await withChatTask(request, "Chat stop cancel [hang-start]", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "hello");
      await expect(page.getByTestId("chat-stop")).toHaveAttribute("aria-label", "Cancel start", { timeout: 40_000 });
      expect((await size()).width).toBeGreaterThan(60);
      await page.getByTestId("chat-stop").click();
    });
  });
});
