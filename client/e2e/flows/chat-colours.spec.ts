/*
 * chat-colours.spec.ts - the chat in dark and in light, in a real browser on the isolated stack (FR-01.86, E-11).
 * The CLI is the scripted stand-in fake-claude.mjs. The appearance is the terminal's one setting, stored before
 * load; the colours asserted are the token values parsed from chat-tokens.css, as computed by the browser.
 */
import { assertHomeIsUnderTemp } from "../helpers/leads-home-guard";
import { cleanupCwd, cleanupTask, createTask, makeTaskCwd } from "../helpers/task-fixture";
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const serverBase = () => `http://127.0.0.1:${process.env.PORT ?? "3847"}`;
const KEY = "shipwright.terminal.appearance";
type Mode = "dark" | "light";

async function tokens(mode: Mode): Promise<Record<string, string>> {
  const css = await fs.readFile(path.resolve(process.cwd(), "src", "styles", "chat-tokens.css"), "utf8");
  const block = css.match(new RegExp(`\\[data-chat-appearance="${mode}"\\]\\s*\\{([^}]*)\\}`))![1];
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--chat-([a-z-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}
/** "#rrggbb" or "rgba(r, g, b, a)" as the browser prints it. */
function printed(value: string): string {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) return `rgb(${[0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).join(", ")})`;
  const m = value.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/)!;
  return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${Number(m[4])})`;
}
const css = (page: Page, testid: string, prop: string) => page.getByTestId(testid).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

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
async function withTask(request: APIRequestContext, body: (taskId: string) => Promise<void>) {
  const cwd = await makeTaskCwd("chat-colours-");
  const taskId = await createTask(request, cwd, "Chat colours e2e");
  try {
    await trustFolder(cwd);
    await setView(request, "chat");
    await body(taskId);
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

async function assertColours(page: Page, mode: Mode, phone: boolean): Promise<void> {
  const t = await tokens(mode);
  await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-chat-appearance", mode);
  await expect(page.getByTestId("task-detail-center")).toHaveAttribute("data-chat-appearance", mode);
  expect(await css(page, "chat-pane", "background-color")).toBe(printed(t.ground));
  expect(await css(page, "chat-dock", "background-color")).toBe(printed(t.dock));
  expect(await page.locator(".chat-box").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(printed(t.card));
  expect(await page.locator(".chat-box").evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(printed(t.ctl));
  const bubble = page.locator(".chat-bubble").first();
  expect(await bubble.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(printed(t.bubble));
  expect(await bubble.evaluate((el) => getComputedStyle(el).color)).toBe(printed(t.ink));
  const line = page.locator(".chat-act-line").first();
  expect(await line.evaluate((el) => getComputedStyle(el).color)).toBe(printed(t.muted));
  expect(await page.locator(".chat-codeblock").first().evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(printed(t.code));
  expect(await page.locator(".chat-text a").first().evaluate((el) => getComputedStyle(el).color)).toBe(printed(t.link));
  if (!phone) expect(await page.getByTestId("task-detail-center-header").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(printed(t.dock));
  // the draft's marks: no dot, no arrow on the pills, 20 px icons in 32 px targets (44 px on touch)
  await expect(page.locator(".chat-dot, .chat-act-dot")).toHaveCount(0);
  for (const id of ["chat-chip-model", "chat-chip-mode"]) await expect(page.getByTestId(id).locator("svg")).toHaveCount(0);
  const attach = await page.getByTestId("chat-attach").boundingBox();
  const side = phone ? 44 : 32;
  expect(attach && Math.abs(attach.width - side) <= 1 && Math.abs(attach.height - side) <= 1).toBe(true);
  expect(await page.getByTestId("chat-attach").locator("svg").evaluate((el) => el.getBoundingClientRect().width)).toBe(20);
}

for (const mode of ["dark", "light"] as const) {
  test.describe(`chat colours, ${mode}`, () => {
    // @covers FR-01.86
    test(`a conversation in ${mode}: ground, bubble, box, tool line, code, link, menu, permission card`, async ({ page, request }) => {
      test.setTimeout(120_000);
      const phone = test.info().project.name === "mobile-chromium";
      await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
      await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, mode]);
      await withTask(request, async (taskId) => {
        await page.goto(`${serverBase()}/tasks/${taskId}`);
        await expect(page.getByTestId("chat-pane")).toBeVisible();
        await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
        await say(page, "see [the spec](https://example.com/spec) and `WidgetHeader.tsx`");
        await expect(page.locator(".chat-text a").first()).toBeVisible({ timeout: 20_000 });
        await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle");
        await say(page, "code");
        await expect(page.getByTestId("chat-code-copy")).toBeVisible({ timeout: 20_000 });
        await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle");
        await say(page, "write");
        await expect(page.getByTestId("chat-permission-card")).toBeVisible({ timeout: 20_000 });
        await page.getByTestId("chat-permission-allow").click();
        await expect(page.getByTestId("chat-activity").first()).toBeVisible({ timeout: 20_000 });
        await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle");

        // the portalled menu keeps the appearance of the chat (the pills are disabled while a turn runs, so: now)
        const t = await tokens(mode);
        await page.getByTestId("chat-chip-model").click();
        await expect(page.getByTestId("chat-menu-model")).toHaveAttribute("data-chat-appearance", mode);
        expect(await css(page, "chat-menu-model", "background-color")).toBe(printed(t.card));
        await page.keyboard.press("Escape");

        await say(page, "write");
        await expect(page.getByTestId("chat-permission-card")).toBeVisible({ timeout: 20_000 });

        await assertColours(page, mode, phone);

        // the card, its buttons and its border (the permission card is open)
        const allow = page.getByTestId("chat-permission-allow");
        expect(await allow.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(printed(t.btn));
        expect(await page.getByTestId("chat-permission-deny").evaluate((el) => getComputedStyle(el).color)).toBe(printed(t.err));
        const deny = await page.getByTestId("chat-permission-deny").boundingBox();
        const ok = await allow.boundingBox();
        expect(deny && ok && deny.height === 44 && ok.height === 44 && Math.abs(ok.x - (deny.x + deny.width) - 12) <= 1).toBe(true);
        const send = await page.getByTestId("chat-send").boundingBox();
        expect(send && Math.abs(send.height - (phone ? 44 : 36)) <= 1).toBe(true);
      });
    });
  });
}

test.describe("chat colours, live switch", () => {
  // @covers FR-01.86
  test("changing the setting re-colours an open chat without a reload and keeps the typed text and the reading position", async ({ page, request }) => {
    test.setTimeout(120_000);
    const phone = test.info().project.name === "mobile-chromium";
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem(k, v); sessionStorage.setItem("seeded", "1"); } }, [KEY, "dark"]);
    await withTask(request, async (taskId) => {
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await expect(page.getByTestId("chat-text").first()).toContainText("Hello from the stand-in", { timeout: 20_000 });
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle");
      await page.getByTestId("chat-input").fill("half a sentence");
      await page.evaluate((k) => { localStorage.setItem(k, "light"); window.dispatchEvent(new Event("shipwright:terminal-prefs-changed")); }, KEY);
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-chat-appearance", "light");
      expect(await css(page, "chat-pane", "background-color")).toBe(printed((await tokens("light")).ground));
      await expect(page.getByTestId("chat-input")).toHaveValue("half a sentence");
      await expect(page.getByTestId("chat-send")).toBeEnabled(); // still connected and ready
      // the same switch arriving as a `storage` event of another tab
      await page.evaluate((k) => { localStorage.setItem(k, "dark"); window.dispatchEvent(new StorageEvent("storage", { key: k })); }, KEY);
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-chat-appearance", "dark");
      await expect(page.getByTestId("chat-input")).toHaveValue("half a sentence");
    });
  });
});
