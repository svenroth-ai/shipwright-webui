/*
 * chat-commands.spec.ts — the slash command list in the task chat, in a real browser on the isolated
 * production stack (FR-01.86, unit 3b; AC-1..AC-10). The CLI is the scripted stand-in fake-claude.mjs,
 * which answers the `initialize` request with a small fixed command list and plays the /context and
 * /compact sequences. Pages open on the server's own origin, as in chat-pane.spec.ts (E-23).
 */
import { assertHomeIsUnderTemp } from "../helpers/leads-home-guard";
import { cleanupCwd, cleanupTask, createTask, makeTaskCwd } from "../helpers/task-fixture";
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const serverBase = () => `http://127.0.0.1:${process.env.PORT ?? "3847"}`;
const SCREENS = path.resolve(process.cwd(), "..", ".shipwright", "runs", "iterate-2026-12-20-chat-commands-mission", "screens");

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
/** One folder, any number of tasks in it (titles), the chat view on; everything is removed afterwards. */
async function withTasks(request: APIRequestContext, titles: string[], body: (taskIds: string[]) => Promise<void>) {
  const cwd = await makeTaskCwd("chat-commands-");
  const ids: string[] = [];
  try {
    for (const t of titles) ids.push(await createTask(request, cwd, t));
    await trustFolder(cwd);
    await setView(request, "chat");
    await body(ids);
  } finally {
    await setView(request, "terminal").catch(() => undefined);
    for (const id of ids) await cleanupTask(request, id);
    await cleanupCwd(cwd);
  }
}
const open = async (page: Page, taskId: string) => {
  await page.goto(`${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-pane")).toBeVisible();
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
};
const say = async (page: Page, text: string) => {
  await page.getByTestId("chat-input").fill(text);
  await page.getByTestId("chat-send").click();
};
/** The message is in the conversation (the status is never idle between its arrival and the end of its turn), then the turn is over. */
const idleWith = async (page: Page, users: number) => {
  await expect(page.getByTestId("chat-user")).toHaveCount(users, { timeout: 20_000 });
  await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle", { timeout: 20_000 });
};
const names = (page: Page) => page.getByTestId("chat-command-name").allTextContents();
const shot = async (page: Page, name: string) => {
  await fs.mkdir(SCREENS, { recursive: true });
  await page.screenshot({ path: path.join(SCREENS, `${name}-${page.viewportSize()?.width ?? 0}.png`) });
};
const typedFocus = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid);

test.describe("slash commands in the chat, desktop", () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1440, height: 900 }); });

  // @covers FR-01.86
  test("the list opens after the first answer, narrows, picks with the keyboard and Escape, and never offers terminal-only or clearing commands (AC-1..AC-5)", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTasks(request, ["Chat commands e2e"], async ([taskId]) => {
      await open(page, taskId as string);
      await say(page, "hello");
      await idleWith(page, 1);

      // AC-1 and AC-5
      await page.getByTestId("chat-input").fill("/");
      await expect(page.getByRole("listbox")).toBeVisible();
      expect(await names(page)).toEqual(["/compact", "/context", "/demo:review", "/goal", "/my-skill", "/project-cmd", "/recap", "/reload-skills", "/skill-doctor"]);
      await expect(page.getByTestId("chat-command-kind")).toHaveText(["built-in", "built-in", "skill", "built-in", "skill", "project", "built-in", "built-in", "built-in"]);
      for (const hidden of ["clear", "reset", "new", "config", "rename", "doctor"]) expect(await names(page)).not.toContain(`/${hidden}`);
      await shot(page, "list");

      // AC-2
      await page.getByTestId("chat-input").fill("/co");
      expect(await names(page)).toEqual(["/compact", "/context"]);
      await page.getByTestId("chat-input").fill("/zzz");
      await expect(page.getByTestId("chat-commands")).toHaveCount(0);
      await page.getByTestId("chat-input").fill("/co x");
      await expect(page.getByTestId("chat-commands")).toHaveCount(0);

      // AC-4 then AC-3: arrows move, Enter picks and sends nothing
      await page.getByTestId("chat-input").fill("/co");
      await page.getByTestId("chat-input").press("ArrowDown");
      await expect(page.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
      await page.getByTestId("chat-input").press("Enter");
      await expect(page.getByTestId("chat-input")).toHaveValue("/context ");
      await expect(page.getByTestId("chat-commands")).toHaveCount(0);
      expect(await typedFocus(page)).toBe("chat-input");
      await expect(page.getByTestId("chat-user")).toHaveCount(1);

      // AC-4: Escape closes, the text stays, Enter then sends it as a message
      await page.getByTestId("chat-input").fill("/co");
      await expect(page.getByTestId("chat-commands")).toBeVisible();
      await page.getByTestId("chat-input").press("Escape");
      await expect(page.getByTestId("chat-commands")).toHaveCount(0);
      await expect(page.getByTestId("chat-input")).toHaveValue("/co");
      await page.getByTestId("chat-input").press("Enter");
      await idleWith(page, 2);

      // AC-3: Tab and a click pick as well
      await page.getByTestId("chat-input").fill("/my");
      await page.getByTestId("chat-input").press("Tab");
      await expect(page.getByTestId("chat-input")).toHaveValue("/my-skill ");
      await page.getByTestId("chat-input").fill("/");
      await page.getByTestId("chat-command").filter({ hasText: "/project-cmd" }).click();
      await expect(page.getByTestId("chat-input")).toHaveValue("/project-cmd ");
      expect(await typedFocus(page)).toBe("chat-input");
      await expect(page.getByTestId("chat-user")).toHaveCount(2);
    });
  });

  // @covers FR-01.86
  test("a command that clears the conversation is refused with the text kept and an explanation (AC-6)", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTasks(request, ["Chat clear e2e"], async ([taskId]) => {
      await open(page, taskId as string);
      await say(page, "hello");
      await idleWith(page, 1);
      await say(page, "/clear");
      await expect(page.getByTestId("chat-problem")).toContainText("detach this task from its history");
      await expect(page.getByTestId("chat-problem")).toContainText("start a new task");
      await expect(page.getByTestId("chat-input")).toHaveValue("/clear");
      await expect(page.getByTestId("chat-user")).toHaveCount(1);
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle");
      await shot(page, "clear-refused");
    });
  });

  // @covers FR-01.86
  test("a local command shows its output as text, and compact shows one quiet line without the summary (E-11, AC-7)", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTasks(request, ["Chat local e2e"], async ([taskId]) => {
      await open(page, taskId as string);
      await say(page, "hello");
      await idleWith(page, 1);
      await say(page, "/context");
      await idleWith(page, 2);
      await expect(page.getByTestId("chat-text").last()).toContainText("Context usage: 12,000 of 200,000 tokens");
      await say(page, "/compact");
      await idleWith(page, 3);
      await expect(page.getByText("Conversation compacted")).toHaveCount(1);
      await expect(page.getByText("SUMMARY-OF-THE-CONVERSATION")).toHaveCount(0);
      await expect(page.getByText("local-command-stdout")).toHaveCount(0);
      await expect(page.locator(".chat-queued")).toHaveCount(0);
      await shot(page, "compact");
    });
  });

  // @covers FR-01.86
  test("a second task in the same folder has the list before anything is sent (AC-8)", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTasks(request, ["Chat folder one", "Chat folder two"], async ([first, second]) => {
      await open(page, first as string);
      await say(page, "hello");
      await idleWith(page, 1);
      await open(page, second as string);
      await expect(page.getByTestId("chat-user")).toHaveCount(0);
      await page.getByTestId("chat-input").fill("/");
      await expect(page.getByTestId("chat-commands")).toBeVisible();
      expect(await names(page)).toContain("/my-skill");
    });
  });

  // @covers FR-01.86
  test("when Claude gives no list there is no list box, and the chat works as before", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTasks(request, ["Chat no list [no-commands]"], async ([taskId]) => {
      await open(page, taskId as string);
      await say(page, "hello");
      await idleWith(page, 1);
      await page.getByTestId("chat-input").fill("/");
      await expect(page.getByTestId("chat-commands")).toHaveCount(0);
      await page.getByTestId("chat-input").press("Enter");
      await idleWith(page, 2);
    });
  });

  // @covers FR-01.86
  test("a task shown as a terminal has no command list and no message field (AC-10)", async ({ page, request }) => {
    const cwd = await makeTaskCwd("chat-commands-term-");
    const taskId = await createTask(request, cwd, "Chat terminal view");
    try {
      await setView(request, "terminal");
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await page.waitForLoadState("networkidle");
      await expect(page.getByTestId("chat-pane")).toHaveCount(0);
      await expect(page.getByTestId("chat-input")).toHaveCount(0);
      await expect(page.getByTestId("chat-commands")).toHaveCount(0);
    } finally {
      await cleanupTask(request, taskId);
      await cleanupCwd(cwd);
    }
  });
});

test.describe("slash commands in the chat, phone", () => {
  test.use({ viewport: { width: 390, height: 520 }, hasTouch: true, isMobile: true });

  // @covers FR-01.86
  test("rows are at least 44 px, a long list scrolls inside itself, the field stays visible and a tap picks without losing the focus (AC-9, AC-3)", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTasks(request, ["Chat phone e2e"], async ([taskId]) => {
      await open(page, taskId as string);
      await page.getByTestId("chat-input").fill("hello");
      await page.getByTestId("chat-send").tap();
      await idleWith(page, 1);

      await page.getByTestId("chat-input").tap();
      await page.getByTestId("chat-input").fill("/");
      const list = page.getByTestId("chat-commands");
      await expect(list).toBeVisible();
      for (const box of await page.getByTestId("chat-command").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(box).toBeGreaterThanOrEqual(44);
      const scroll = await list.evaluate((e) => ({ overflowY: getComputedStyle(e).overflowY, client: e.clientHeight, content: e.scrollHeight }));
      expect(scroll.overflowY).toBe("auto");
      expect(scroll.content).toBeGreaterThan(scroll.client); // the list is bounded by the pane and scrolls inside itself
      const listBox = (await list.boundingBox())!;
      const fieldBox = (await page.getByTestId("chat-input").boundingBox())!;
      const view = page.viewportSize()!;
      expect(fieldBox.y).toBeGreaterThanOrEqual(0);
      expect(fieldBox.y + fieldBox.height).toBeLessThanOrEqual(view.height);
      expect(listBox.y + listBox.height).toBeLessThanOrEqual(fieldBox.y + 1);
      await shot(page, "phone-list");

      await page.getByTestId("chat-command").filter({ hasText: "/my-skill" }).tap();
      await expect(page.getByTestId("chat-input")).toHaveValue("/my-skill ");
      expect(await typedFocus(page)).toBe("chat-input");
      await expect(page.getByTestId("chat-commands")).toHaveCount(0);
      await expect(page.getByTestId("chat-user")).toHaveCount(1);
    });
  });
});

test.describe("slash commands in the chat, a long name on a phone", () => {
  test.use({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });

  // @covers FR-01.86
  test("a long command name ends in an ellipsis before the kind label, which stays fully inside the row; nothing scrolls sideways and the row is at least 44 px high", async ({ page, request }) => {
    test.setTimeout(120_000);
    const LONG = "demo-plugin:a-very-long-command-name-for-phones";
    await withTasks(request, ["Chat long name e2e [many-commands]"], async ([taskId]) => {
      await open(page, taskId as string);
      await page.getByTestId("chat-input").fill("hello");
      await page.getByTestId("chat-send").tap();
      await idleWith(page, 1);
      await page.getByTestId("chat-input").tap();
      await page.getByTestId("chat-input").fill(`/${LONG.slice(0, 11)}`);
      const row = page.getByTestId("chat-command").filter({ hasText: LONG });
      await expect(row).toHaveCount(1);
      const name = row.getByTestId("chat-command-name");
      const kind = row.getByTestId("chat-command-kind");
      await expect(name).toHaveAttribute("title", `/${LONG}`);
      const [rowBox, nameBox, kindBox] = [(await row.boundingBox())!, (await name.boundingBox())!, (await kind.boundingBox())!];
      expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(kindBox.x + 0.5);
      expect(kindBox.x).toBeGreaterThanOrEqual(rowBox.x);
      expect(kindBox.x + kindBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 0.5);
      expect(rowBox.height).toBeGreaterThanOrEqual(44);
      const cut = await name.evaluate((e) => ({ clipped: e.scrollWidth > e.clientWidth, overflow: getComputedStyle(e).textOverflow }));
      expect(cut).toEqual({ clipped: true, overflow: "ellipsis" }); // the name is really the thing that gave way
      const list = await page.getByTestId("chat-commands").evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
      expect(list.scroll).toBeLessThanOrEqual(list.client);
      await shot(page, "phone-long-name");
    });
  });
});

test.describe("slash commands in the chat, a short screen (the phone keyboard is up)", () => {
  // A real soft keyboard shrinks the app shell (keyboard-fit.css: --app-vh) while the screen units (dvh) stay at the full height:
  // the page is 390x700 and the shell is then cut to 300 px the way useKeyboardViewportFit does it.
  test.use({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });
  const KEYBOARD_VH = 300;

  // @covers FR-01.86
  test("a long list is bounded by the pane: it scrolls inside itself and the message field stays fully visible below it (AC-9, E-12)", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTasks(request, ["Chat short e2e [many-commands]"], async ([taskId]) => {
      await open(page, taskId as string);
      await page.getByTestId("chat-input").fill("hello"); // the process, and with it the list, starts with the first message
      await page.getByTestId("chat-send").tap();
      await idleWith(page, 1);
      await page.getByTestId("chat-input").tap();
      await page.getByTestId("chat-input").fill("/");
      await page.evaluate((vh) => { // after the focus change: the hook clears these flags on every focus event while no real keyboard is up
        document.documentElement.setAttribute("data-kbd-open", "");
        document.documentElement.style.setProperty("--app-vh", `${vh}px`);
      }, KEYBOARD_VH);
      const list = page.getByTestId("chat-commands");
      await expect(list).toBeVisible();
      expect(await page.getByTestId("chat-command").count()).toBeGreaterThan(30);
      const scroll = await list.evaluate((e) => ({ overflowY: getComputedStyle(e).overflowY, client: e.clientHeight, content: e.scrollHeight }));
      expect(scroll.overflowY).toBe("auto");
      expect(scroll.content).toBeGreaterThan(scroll.client);
      const view = { width: 390, height: KEYBOARD_VH };
      const listBox = (await list.boundingBox())!;
      const fieldBox = (await page.getByTestId("chat-input").boundingBox())!;
      const paneBox = (await page.getByTestId("chat-pane").boundingBox())!;
      expect(fieldBox.y).toBeGreaterThanOrEqual(0);
      expect(fieldBox.y + fieldBox.height).toBeLessThanOrEqual(view.height);
      expect(fieldBox.y).toBeGreaterThanOrEqual(paneBox.y);
      expect(fieldBox.y + fieldBox.height).toBeLessThanOrEqual(paneBox.y + paneBox.height + 1);
      expect(listBox.y).toBeGreaterThanOrEqual(paneBox.y);
      expect(listBox.y + listBox.height).toBeLessThanOrEqual(fieldBox.y + 1);
      await shot(page, "short-list");
    });
  });
});
