/*
 * tablet-density-hits.spec.ts - real taps on a touch tablet (FR-01.38): just outside the painted box but
 * inside the touch area, and the control that reacted is named. Also a phone held sideways, stacked switch
 * rows, every icon tool of the title bars, and Send/Stop at the bottom for each input kind (FR-01.86).
 */
import { test, expect, type Locator, type Page } from "@playwright/test";

import { idle, say, setView, withChatTask } from "../helpers/chat-task";
import { expectActionsInBar } from "../helpers/chat-composer";
import { mockInbox } from "../helpers/inbox-fixture";
import { openChat, TABLET, visible, withBoard, withTaskFiles } from "../helpers/tablet-density";
import { touchOf } from "../helpers/touch-area";

const box = async (locator: Locator) => (await locator.boundingBox())!;

/** A finger `dy` pixels above (negative) or below the drawn box of the control. */
async function tapBeside(page: Page, locator: Locator, dy: number): Promise<void> {
  const b = await box(locator);
  await page.touchscreen.tap(b.x + b.width / 2, dy < 0 ? b.y + dy : b.y + b.height + dy);
}

/** The test id (or own class) of what a finger meets at the point. */
const metAt = (page: Page, x: number, y: number) => page.evaluate(([px, py]) => {
  const hit = document.elementFromPoint(px, py);
  const owner = hit?.closest("button, a, label, input, [data-testid]");
  return owner?.getAttribute("data-testid") ?? owner?.textContent?.trim() ?? "";
}, [x, y]);

/** The touch areas (box united with the pseudo areas) of two controls share no point. */
async function apart(a: Locator, b: Locator, where: string): Promise<void> {
  const rect = async (l: Locator) => {
    const r = await box(l);
    const t = await touchOf(l);
    return { x1: r.x + r.width / 2 - t.areaW / 2, x2: r.x + r.width / 2 + t.areaW / 2, y1: r.y + r.height / 2 - t.areaH / 2, y2: r.y + r.height / 2 + t.areaH / 2 };
  };
  const [p, q] = [await rect(a), await rect(b)];
  const dx = Math.min(p.x2, q.x2) - Math.max(p.x1, q.x1);
  const dy = Math.min(p.y2, q.y2) - Math.max(p.y1, q.y1);
  expect(Math.min(dx, dy), `${where}: areas overlap by ${dx} x ${dy}`).toBeLessThanOrEqual(0.5);
}

/** Icon-only title bar tools that are not 36 by 36. The split button's caret is half of one control (44 wide, so its
 *  halo never covers "New"); the Board/List switch is out of scope (spec). */
const oddTools = (head: Locator) => head.locator("button:visible, a[href]:visible").evaluateAll((els) => els.flatMap((el) => {
  if ((el as HTMLElement).innerText.trim() !== "" || el.matches(".bps-caret, .page-head-search-close, .board-view-switch *")) return [];
  const r = el.getBoundingClientRect();
  return Math.abs(r.width - 36) <= 1 && Math.abs(r.height - 36) <= 1 ? [] : [`${el.getAttribute("data-testid") ?? el.outerHTML.slice(0, 80)} ${r.width}x${r.height}`];
}));

test.describe("taps inside the touch area", () => {
  // @covers FR-01.38
  test("a wrapped pill, upper and lower row, takes the tap beside it", { tag: ["@FR-01.38"] }, async ({ page }) => {
    await mockInbox(page);
    await page.setViewportSize(TABLET);
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-card-q-a")).toBeVisible();
    await page.addStyleTag({ content: ".toggle-pills { max-width: 220px; }" });
    const pills = page.locator(".toggle-pill:visible");
    const tops = await pills.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    const rows = [...new Set(tops)];
    expect(rows.length).toBeGreaterThan(1);
    const upper = pills.nth(tops.lastIndexOf(rows[0]));
    const lower = pills.nth(tops.indexOf(rows[1]));
    await apart(upper, lower, "upper and lower pill");
    await tapBeside(page, lower, 5);
    await expect(lower).toHaveAttribute("aria-pressed", "true");
    await tapBeside(page, upper, -5);
    await expect(upper).toHaveAttribute("aria-pressed", "true");
  });

  // @covers FR-01.38
  test("a switch toggles from below its painted track", { tag: ["@FR-01.38"] }, async ({ page, request }) => {
    await setView(request, "chat");
    try {
      await page.setViewportSize(TABLET);
      await page.goto("/settings/terminal");
      const sw = page.getByTestId("settings-chat-remote-switch");
      await sw.scrollIntoViewIfNeeded();
      const before = await sw.isChecked();
      await tapBeside(page, sw, 8);
      await expect(sw).toBeChecked({ checked: !before });
      await tapBeside(page, sw, -8);
      await expect(sw).toBeChecked({ checked: before });
    } finally {
      await request.put("/api/settings", { data: { chatRemoteControl: false } });
      await setView(request, "terminal");
    }
  });

  // @covers FR-01.38
  test("tabs, file rows and output rows each react to their own tap", { tag: ["@FR-01.38"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTaskFiles(page, request, "Density taps", async (taskId) => {
      await page.setViewportSize(TABLET);
      await openChat(page, taskId);
      const left = page.getByTestId("pane-tab-left");
      const info = page.getByTestId("pane-tab-info");
      await apart(page.getByTestId("pane-tab-terminal"), left, "neighbouring tabs");
      await tapBeside(page, left, 5);
      const rows = page.locator(".ft-node:visible");
      await expect(rows).toHaveCount(2);
      const [first, second] = [await box(rows.nth(0)), await box(rows.nth(1))];
      expect(await metAt(page, first.x + 40, first.y + first.height - 1)).toContain("notes.md");
      expect(await metAt(page, second.x + 40, second.y + 1)).toContain("README.md");
      for (const [row, name] of [[first, "notes.md"], [second, "README.md"]] as const) {
        for (const y of [row.y + 1, row.y + row.height - 1]) {
          const more = await box(visible(page, `folder-tree-more-${name}`));
          expect(await metAt(page, more.x + more.width / 2, y)).toBe(`folder-tree-more-${name}`);
        }
      }
      await tapBeside(page, info, -5);
      const outputs = page.locator('[data-testid="env-output"]:visible');
      await expect(outputs).toHaveCount(2);
      const [one, two] = [await box(outputs.nth(0)), await box(outputs.nth(1))];
      expect((await touchOf(outputs.nth(0))).areaH).toBeCloseTo(one.height, 0);
      await apart(outputs.nth(0), outputs.nth(1), "output rows");
      const names = await outputs.allTextContents();
      const rowAt = (x: number, y: number) => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('[data-testid="env-output"]')?.textContent ?? "", [x, y]);
      expect(await rowAt(one.x + 30, one.y + one.height - 1), "bottom edge of the first row").toContain("notes.md");
      expect(await rowAt(two.x + 30, two.y + 1), "top edge of the second row").toContain("README.md");
      const nodes = page.locator(".rec-node:visible");
      const count = await nodes.count();
      for (let i = 0; i < count; i++) {
        const t = await touchOf(nodes.nth(i));
        expect(t.h, "an artifact row is at least 44px").toBeGreaterThanOrEqual(43.5);
        expect(t.areaH, "an artifact row is its own area").toBeCloseTo(t.h, 0);
        if (i > 0) await apart(nodes.nth(i - 1), nodes.nth(i), "artifact rows");
      }
      // the lower edge of the first output row opens that file, not the next one
      await page.touchscreen.tap(one.x + 30, one.y + one.height - 2);
      await expect(page.locator('[data-testid^="viewer-tab-close-"]')).toHaveCount(1);
      await expect(page.getByTestId(`viewer-tab-close-${names[0].trim()}`)).toBeVisible();
    });
  });

  // @covers FR-01.38
  test("the show-more button under the output rows takes no tap from the last row", { tag: ["@FR-01.38"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    const extra = ["a.md", "b.md", "c.md", "d.md", "e.md", "f.md"];
    await withTaskFiles(page, request, "Density more", async (taskId) => {
      await page.setViewportSize({ width: 1180, height: 820 });
      await openChat(page, taskId);
      const more = page.locator(".env-more:visible");
      await more.scrollIntoViewIfNeeded();
      const row = page.locator('[data-testid="env-output"]:visible').last();
      const [r, m] = [await box(row), await box(more)];
      const at = (y: number) => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest("button")?.textContent ?? "", [m.x + m.width / 2, y]);
      for (const dy of [1, 2, 3, 4]) expect(await at(r.y + r.height - dy), `${dy}px above the last row's bottom edge`).toBe(await row.textContent());
      expect(await at(m.y + 1)).toBe(await more.textContent());
      expect(await at(m.y + m.height - 1)).toBe(await more.textContent());
      await apart(row, more, "last output row and the button");
    }, extra);
  });

  // @covers FR-01.38
  test("stacked switch rows keep a 44px pitch and never toggle their neighbour", { tag: ["@FR-01.38"] }, async ({ page }) => {
    await page.setViewportSize(TABLET);
    await page.goto("/settings");
    await expect(page.locator(".page-head").first()).toBeVisible();
    await page.evaluate(() => {
      const list = document.createElement("div");
      list.style.cssText = "position:fixed;inset:100px 100px auto 100px;z-index:999;background:#fff;display:flex;flex-direction:column";
      list.innerHTML = [0, 1, 2].map((i) => `<label class="org-choice sw-switch-row" data-testid="row-${i}"><span>Folder ${i}</span><input class="sw-switch" type="checkbox"></label>`).join("");
      document.body.append(list);
    });
    const rows = page.locator(".org-choice");
    const tops = await rows.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
    expect(tops[1] - tops[0]).toBeGreaterThanOrEqual(43.5);
    for (let i = 0; i < 3; i++) {
      const sw = rows.nth(i).locator("input");
      expect((await touchOf(sw)).h).toBeCloseTo(22, 0);
      const b = await box(sw);
      for (const dy of [-21, 21]) {
        const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest(".org-choice")?.getAttribute("data-testid"), [b.x + b.width / 2, b.y + b.height / 2 + dy]);
        expect(hit, `row ${i} at ${dy}`).toBe(`row-${i}`);
      }
    }
  });

  // @covers FR-01.38
  test("every icon tool of a title bar is 36 by 36 and neighbours split the gap", { tag: ["@FR-01.38"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withBoard(page, request, async (projectId) => {
      for (const width of [820, 1180]) {
        await page.setViewportSize({ width, height: width === 820 ? 1180 : 820 });
        for (const route of ["/", "/triage", "/projects", "/inbox", `/projects/${projectId}/log`]) {
          await page.goto(route);
          const head = page.locator(".page-head:visible").first();
          await expect(head).toBeVisible();
          await page.waitForLoadState("networkidle");
          if (route.endsWith("/log")) await expect(head.getByTestId("shipslog-iterate-search-toggle")).toBeVisible();
          expect(await oddTools(head), `${route} at ${width}`).toEqual([]);
          const fields = head.locator("input:visible");
          for (const field of await fields.all()) {
            const t = await touchOf(field);
            expect(t.h, `${route} search field at ${width}`).toBeGreaterThanOrEqual(43.5);
            expect(t.font).toBe("16px");
          }
        }
      }
      // Ship's Log with the search open: "New" and "Open board" lose their labels on a narrow title bar
      await page.setViewportSize(TABLET);
      await page.goto(`/projects/${projectId}/log`);
      await page.getByTestId("shipslog-iterate-search-toggle").click();
      const open = page.locator('.page-head[data-search="open"]');
      await expect(open).toBeVisible();
      await expect(open.locator(".sl-head-create > span")).toBeHidden();
      expect(await oddTools(open), "/log with the search open").toEqual([]);
      for (const tool of await open.locator(".sl-head-create, .sl-head-btn").all()) expect((await touchOf(tool)).areaW).toBeGreaterThanOrEqual(43.5);
      // expanded navigation: "Open board" is icon-only with the search closed, too
      await page.goto(`/projects/${projectId}/log`);
      await page.getByTestId("sidebar-inline").getByRole("button", { name: "Expand sidebar" }).tap();
      const closed = page.locator(".page-head:visible").first();
      await expect(closed.locator(".sl-head-btn > span")).toBeHidden();
      expect(await oddTools(closed), "/log with expanded navigation").toEqual([]);
      await page.setViewportSize(TABLET);
      await page.goto("/triage");
      const a = visible(page, "triage-legend-button");
      const b = visible(page, "triage-view-button");
      const [p, q] = [await box(a), await box(b)];
      const [l, r] = p.x < q.x ? [p, q] : [q, p];
      const [lId, rId] = p.x < q.x ? ["triage-legend-button", "triage-view-button"] : ["triage-view-button", "triage-legend-button"];
      const gap = r.x - (l.x + l.width);
      if (gap <= 12) {
        expect(await metAt(page, l.x + l.width + 2, l.y + l.height / 2)).toBe(lId);
        expect(await metAt(page, r.x - 2, r.y + r.height / 2)).toBe(rId);
      }
    });
  });
});

test.describe("a phone held sideways stays a phone", () => {
  test.use({ viewport: { width: 844, height: 390 } });
  // @covers FR-01.38
  test("844 by 390 keeps the phone's 44px controls", { tag: ["@FR-01.38"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withTaskFiles(page, request, "Density sideways", async (taskId) => {
      await openChat(page, taskId);
      await expect(page.locator("html")).toHaveAttribute("data-screen", "phone");
      await expect(page.locator("html")).toHaveAttribute("data-width", "medium");
      expect(await page.getByTestId("chat-input").evaluate((el) => getComputedStyle(el).fontSize)).toBe("16px");
      for (const id of ["mission-tab-mission", "pane-tab-terminal"]) expect((await touchOf(visible(page, id))).h).toBeCloseTo(44, 0);
      await page.goto("/");
      expect((await touchOf(visible(page, "board-search-input-toggle"))).h).toBeCloseTo(44, 0);
    });
  });
});

/** Send, then Stop while a turn runs: at the end of the box's bottom row, empty field and several lines. */
async function actionsAtTheBottom(page: Page, taskId: string): Promise<void> {
  await openChat(page, taskId);
  const field = page.getByTestId("chat-input");
  await expectActionsInBar(page, "chat-send");
  await field.fill("one\ntwo\nthree\nfour");
  expect((await field.boundingBox())!.height, "the field grew").toBeGreaterThan(50);
  await expectActionsInBar(page, "chat-send");
  // keyboard order: field, plus, the two pills, send
  await field.focus();
  for (const id of ["chat-attach", "chat-chip-model", "chat-chip-mode", "chat-send"]) {
    await page.keyboard.press("Tab");
    await expect(page.getByTestId(id)).toBeFocused();
  }
  await field.fill("");
  await say(page, "long");
  await expectActionsInBar(page, "chat-stop");
  await field.fill("one\ntwo\nthree");
  await expectActionsInBar(page, "chat-stop");
  await page.getByTestId("chat-stop").click();
  await idle(page);
}

for (const [name, use] of [
  ["390 touch", { viewport: { width: 390, height: 844 } }],
  ["820 touch", { viewport: { width: 820, height: 1180 } }],
  ["1280 mouse", { viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false }],
] as const) {
  test.describe(`message box, ${name}`, () => {
    test.use(use);
    // @covers FR-01.86
    test("Send and Stop end the bottom row of the message box, also under a multi-line field", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
      test.setTimeout(90_000);
      await withChatTask(request, "Density bottom", true, async (taskId) => actionsAtTheBottom(page, taskId));
    });
  });
}
