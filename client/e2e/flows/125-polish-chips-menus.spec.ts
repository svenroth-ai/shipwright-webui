import { expect, test, type Locator, type Page } from "@playwright/test";
import path from "node:path";

import { seedCampaigns } from "../helpers/campaign-fixture";
import { cleanupProject, cleanupTaskCwd, seedProject, seedTask, setActiveProject } from "../helpers/fixtures";
import { mockInbox } from "../helpers/inbox-fixture";
import { patchStoreRow } from "../helpers/isolated-store";
import { PIPELINE_RUN_ID, seedPipeline } from "../helpers/pipeline-fixture";
import { HIGH, seedTriageDevices } from "../helpers/triage-devices-fixture";
import { DESKTOP, PHONE, TABLET, TABLET_WIDE, open as openTriage } from "../helpers/triage-devices-page";

const style = (node: Locator) => node.evaluate((el) => {
  const css = getComputedStyle(el);
  const box = el.getBoundingClientRect();
  const before = getComputedStyle(el, "::before");
  return { text: el.textContent?.trim(), width: box.width, height: box.height, bg: css.backgroundColor,
    color: css.color, border: css.border, outline: css.outline, thumb: [before.width, before.height, before.transform],
    className: el.getAttribute("class"), icons: Array.from(el.querySelectorAll("svg"), (svg) => [svg.getAttribute("class"), getComputedStyle(svg).display]) };
});

const chipDot = (node: Locator) => node.evaluate((el) => {
  const dot = getComputedStyle(el, "::before");
  return [dot.width, dot.height, dot.position, dot.backgroundColor];
});

async function observe(page: Page, name: string, node: Locator) {
  await expect(node).toBeVisible();
  const data = await style(node);
  const width = page.viewportSize()!.width;
  if (name.endsWith("switch")) {
    const mouse = width === DESKTOP.width;
    const phone = width < 600; // a tablet draws the switch at the mouse size (touch-tablet.css)
    await expect(page.locator("html")).toHaveAttribute("data-input", mouse ? "mouse" : "touch");
    expect.soft([data.width, data.height], `${name} at ${width}`).toEqual(phone ? [51, 31] : [36, 22]);
    expect.soft(data.thumb.slice(0, 2), `${name} thumb at ${width}`).toEqual(phone ? ["27px", "27px"] : ["18px", "18px"]);
    await expect.soft(node).toHaveAccessibleName(/\S/);
    const start = await node.isChecked();
    const position = () => node.evaluate((el) => {
      const transform = getComputedStyle(el, "::before").transform;
      return transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m41;
    });
    const travel = phone ? 20 : 14; // the knob travels with the drawn track
    await expect.poll(position).toBe(start ? travel : 0);
    if (mouse) {
      await page.keyboard.press("Tab");
      await node.focus();
      await expect.soft(node).toHaveCSS("outline-style", "solid");
    }
    const toggle = () => mouse ? node.press("Space") : node.tap();
    await toggle();
    await expect(node).toBeChecked({ checked: !start });
    await expect.poll(position).toBe(start ? 0 : travel);
    await toggle();
    await expect(node).toBeChecked({ checked: start });
    await expect.poll(position).toBe(start ? travel : 0);
    if (mouse) {
      expect.soft(await node.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const row = el.closest("label")?.getBoundingClientRect();
        return !row || (row.left <= rect.left && row.right >= rect.right && row.top <= rect.top && row.bottom >= rect.bottom);
      })).toBe(true);
    }
  }
  return data;
}

async function shot(page: Page, name: string) {
  if (process.env.POLISH_SHOTS) {
    await page.screenshot({ path: path.join(process.env.POLISH_SHOTS, `${name}-${page.viewportSize()!.width}.png`), animations: "disabled" });
  }
}

async function menuRows(page: Page, name: string, menu: Locator, rows: string) {
  await expect(menu).toBeVisible();
  const entries = await menu.locator(rows).evaluateAll((items) => items.map((el) => ({
    id: el.getAttribute("data-testid"), text: el.textContent?.trim(),
    icon: el.querySelector("svg")?.getAttribute("class"),
    height: el.getBoundingClientRect().height,
  })));
  await shot(page, name);
  if (name === "card menu" || name === "header menu") {
    const icons = name === "card menu" ? ["pencil", "move", "flag", "check", null, "trash2"] :
      ["pencil", "sliders-horizontal", "clipboard", "folder", "check", "square", "refresh-cw", "info", null, "trash2"];
    expect.soft(entries.map((entry) => entry.icon?.split(" ")[1] ?? null)).toEqual(icons.map((icon) => icon && `lucide-${icon}`));
    if (page.viewportSize()!.width !== DESKTOP.width) {
      expect.soft(entries.filter((entry) => entry.id).every((entry) => entry.height >= 44)).toBe(true);
    }
  } else if (name === "triage snooze") {
    expect.soft(entries.map((entry) => entry.text?.replace(/ \(\d{4}-\d{2}-\d{2}\)$/, "")))
      .toEqual(["Tomorrow", "In 1 week", "In 1 month", "No date", "Pick a date…"]);
    expect.soft(entries.every((entry) => entry.icon !== undefined)).toBe(true);
  }
  return entries;
}

for (const touch of [false, true]) {
  test.describe(`switch input parity (${touch ? "touch" : "mouse"})`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport: DESKTOP, hasTouch: touch, isMobile: touch });
    test("input mode rather than the viewport chooses the switch size", async ({ page }) => {
      await page.goto("/settings/reminder-mail"); // a phone lists /settings as an index without any switch
      for (const viewport of [DESKTOP, TABLET_WIDE, PHONE]) {
        await page.setViewportSize(viewport);
        expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(touch);
        await expect(page.locator("html")).toHaveAttribute("data-input", touch ? "touch" : "mouse");
        const control = page.locator(".sw-switch:visible").first();
        await expect(control).toBeVisible();
        const { width, height } = (await control.boundingBox())!;
        expect([width, height]).toEqual(touch && viewport.width < 600 ? [51, 31] : [36, 22]); // only a touch phone keeps the large track
      }
    });
  });
}

for (const viewport of [PHONE, TABLET, TABLET_WIDE, DESKTOP]) {
  const touch = viewport !== DESKTOP;
  test.describe(`mobile polish at ${viewport.width}`, { tag: ["@FR-01.38"] }, () => {
    // The 820px title-bar instability is covered by the tablet-header unit.
    // Use the standard interaction fixture here; the badge parity case also
    // checks reduced motion without requiring a stable toolbar click.
    test.use({ viewport, hasTouch: touch, isMobile: touch });

    test("board, list and task header use consistent chips and menu actions", async ({ page, request }) => {
      const project = await seedProject(request, { name: "Polish test project", adopted: true,
        files: { ".shipwright/compliance/dashboard.md": "### Control Grade: **A** (99/100)\n" } });
      const tasks = [];
      try {
        await setActiveProject(page, project.projectId);
        seedPipeline(project.path);
        seedCampaigns(project.path, [{ slug: "polish-test", status: "active", total: 3, done: 1 }]);
        const short = await seedTask(request, { projectId: project.projectId, title: "Short draft" });
        tasks.push(short);
        const long = await seedTask(request, { projectId: project.projectId,
          title: "Review a very long example task title that wraps across two lines on the board card",
          files: { "notes.md": "# Fixture\n" } });
        tasks.push(long);
        const patch = await request.patch(`/api/external/tasks/${long.taskId}`, { data: { phase: "build", phaseLabel: "Build", taskStateId: "blocked" } });
        expect(patch.ok()).toBe(true);
        await page.goto("/");
        await expect(page.getByTestId(`task-card-${long.taskId}`)).toBeVisible();
        const circle = (id: string) => page.getByTestId(`task-card-open-${id}`).locator("svg").first().boundingBox();
        expect.soft((await circle(long.taskId))!.width).toBe((await circle(short.taskId))!.width);
        const card = page.getByTestId(`task-card-${long.taskId}`);
        const draft = await observe(page, "board-session", card.locator(".sw-session-state"));
        expect.soft(draft.text).toBe("Draft");
        const boardState = card.getByTestId(`task-state-badge-${long.taskId}`);
        const state = await observe(page, "board-state", boardState);
        const boardStateDot = await chipDot(boardState);
        expect.soft([state.text, state.bg, state.thumb[0]]).toEqual(["Blocked", "rgb(245, 245, 244)", "8px"]);
        const cardPhase = card.locator(".sw-phase-chip");
        await expect(cardPhase.locator("svg.lucide-layers")).toBeVisible();
        const phase = await observe(page, "board-phase", cardPhase);
        expect.soft([phase.text, phase.bg, phase.border]).toEqual(["Build", "rgb(239, 248, 255)", "1px solid rgb(178, 221, 255)"]);
        const create = await observe(page, "board create", page.getByTestId(viewport === PHONE ? "create-menu-caret" : "create-menu-primary"));
        expect.soft(create.bg).toBe("rgb(14, 122, 107)");
        await page.getByTestId(`pipeline-strip-${PIPELINE_RUN_ID}-toggle`).click();
        const pipe = page.getByTestId("task-board-pipelines-lane");
        const campaign = page.getByTestId("task-board-campaigns-lane");
        const pipeLaunch = pipe.getByRole("button", { name: /^Launch/ }).first();
        const cardLaunch = await observe(page, "card launch", card.getByRole("button", { name: "Launch" }));
        expect.soft((await observe(page, "pipeline launch", pipeLaunch)).bg).toBe(cardLaunch.bg);
        expect.soft((await observe(page, "pipeline step", pipeLaunch.locator(".."))).border).not.toContain("rgb(28, 25, 23)");
        const campaignToggle = page.getByTestId("campaign-strip-polish-test-toggle");
        await campaignToggle.click();
        await expect(campaignToggle).toHaveAttribute("aria-expanded", "true");
        await expect(page.getByTestId(`pipeline-strip-${PIPELINE_RUN_ID}-toggle`)).toHaveAttribute("aria-expanded", "true");
        const campaignLaunches = campaign.getByRole("button", { name: /^Launch/ });
        await expect(campaignLaunches).toHaveCount(2);
        for (const launch of await campaignLaunches.all()) {
          await expect(launch).toHaveCSS("background-color", cardLaunch.bg);
        }
        await shot(page, "board");
        await page.getByTestId(`task-card-menu-${long.taskId}`).click();
        const cardMenu = touch && viewport === PHONE ? page.getByRole("dialog") : page.getByRole("menu").first();
        await menuRows(page, "card menu", cardMenu, viewport === PHONE ? ".sw-actions > button, .sw-actions > [role=separator]" : ":scope > [role^=menuitem], :scope > [role=separator]");
        await page.keyboard.press("Escape");
        await page.goto("/?view=list");
        const row = page.getByTestId(`task-list-row-${long.taskId}`);
        expect.soft((await observe(page, "list state", row.locator(".sw-session-state"))).text).toBe("Draft");
        const listState = row.getByTestId(`task-state-badge-${long.taskId}`);
        expect.soft(await chipDot(listState)).toEqual(boardStateDot);
        const rowPhase = row.locator(".sw-phase-chip");
        await expect(rowPhase.locator("svg.lucide-layers")).toBeVisible();
        const listPhase = await observe(page, "list phase", rowPhase);
        expect.soft([listPhase.text, listPhase.bg, listPhase.border]).toEqual([phase.text, phase.bg, phase.border]);
        await shot(page, "list");
        await page.goto(`/tasks/${long.taskId}`);
        const header = page.getByTestId("task-detail-header");
        await expect(header.getByTestId("task-state-badge")).toHaveText("Draft");
        if (viewport !== PHONE) {
          const headPhase = header.getByTestId("task-detail-phase");
          await expect(headPhase.locator("svg.lucide-layers")).toBeVisible();
          const headerPhase = await observe(page, "header phase", headPhase);
          expect.soft([headerPhase.text, headerPhase.bg, headerPhase.border]).toEqual([phase.text, phase.bg, phase.border]);
          await expect(header.getByTestId(`task-state-badge-${long.taskId}`)).toHaveText("Blocked");
          if (viewport !== TABLET) {
            await expect(page.getByTestId("instr-grade").filter({ visible: true }).first()).not.toHaveClass(/\bhl\b/);
          }
        }
        await shot(page, "task");
        await page.getByTestId("task-detail-menu-trigger").click();
        await menuRows(page, "header menu", page.getByTestId("task-detail-menu"), ".sw-actions > button, .sw-actions > [role=separator], :scope > [role^=menuitem], :scope > [role=separator]");
        await page.keyboard.press("Escape");
        if (viewport === PHONE || viewport === TABLET) await page.getByTestId("pane-tab-left").click();
        await observe(page, "task file-tree switch", page.getByTestId("folder-tree-show-ignored-label").getByRole("checkbox"));
      } finally {
        for (const task of tasks.reverse()) await cleanupTaskCwd(request, task);
        await cleanupProject(request, project);
      }
    });

    // @covers FR-01.38
    test("shares the non-draft session badge on the card, list and header", async ({ page, request }) => {
      test.skip(viewport === PHONE, "phone title bar deliberately shows only the dot");
      await page.emulateMedia({ reducedMotion: "reduce" });
      const project = await seedProject(request, { name: "Session badge parity" });
      const task = await seedTask(request, { projectId: project.projectId, title: "Awaiting a session" });
      const readBadge = async (badge: Locator) => {
        await expect(badge).toHaveAttribute("data-state", "awaiting_external_start");
        const face = await style(badge);
        const dot = await style(badge.locator(':scope > [aria-hidden="true"]'));
        return [face.text, face.color, face.bg, dot.bg, dot.width, dot.height];
      };
      try {
        patchStoreRow(task.taskId, { state: "awaiting_external_start", launchedAt: new Date().toISOString() });
        const refreshed = await request.patch(`/api/external/tasks/${task.taskId}`, { data: { tags: [] } });
        expect(refreshed.ok()).toBe(true);
        await setActiveProject(page, project.projectId);
        await page.goto("/");
        const card = await readBadge(page.getByTestId(`task-card-${task.taskId}`).locator(".sw-session-state"));
        expect.soft(card).toEqual(["Awaiting launch", "rgb(23, 92, 211)", "rgb(239, 248, 255)", "rgb(23, 92, 211)", 7, 7]);
        await page.goto("/?view=list");
        expect.soft(await readBadge(page.getByTestId(`task-list-row-${task.taskId}`).locator(".sw-session-state"))).toEqual(card);
        await page.goto(`/tasks/${task.taskId}`);
        expect(await readBadge(page.getByTestId("task-state-badge"))).toEqual(card);
      } finally {
        await cleanupTaskCwd(request, task);
        await cleanupProject(request, project);
      }
    });

    test("Triage menus expose snooze choices and unchecked choices", async ({ page, request }) => {
      test.skip(viewport === PHONE, "compare the existing tablet and desktop popovers");
      const projects = await seedTriageDevices(request);
      try {
        await openTriage(page);
        // a narrow touch tablet (820) shares the phone's "View and filters" sheet; wider screens keep the funnel menu
        const sheet = viewport === TABLET;
        await page.getByTestId(sheet ? "triage-view-button" : "triage-filter-menu-trigger").click();
        const filter = page.getByRole(sheet ? "checkbox" : "menuitemcheckbox", { name: /Critical/ });
        await expect(filter).toHaveAttribute("aria-checked", "false");
        await expect(filter.locator("span").first()).toHaveCSS("border-top-width", "1px");
        await shot(page, "triage-filter");
        await page.keyboard.press("Escape");
        const row = page.getByTestId(`triage-item-${HIGH}`);
        if (touch) {
          await row.getByTestId(`triage-row-${HIGH}-more`).click();
          await page.getByRole("button", { name: "Snooze…" }).click();
        } else {
          await row.hover();
          await row.getByTestId(`triage-snooze-menu-${HIGH}`).click();
        }
        await menuRows(page, "triage snooze", page.getByRole("dialog").last(), 'button');
      } finally {
        for (const project of projects) await cleanupProject(request, project);
      }
    });

    test("settings, project settings and the Ship's Log show shared affordances", async ({ page, request }) => {
      test.skip(viewport === PHONE, "desktop and tablet comparison of settings forms");
      const project = await seedProject(request, { name: "Settings test project", adopted: true });
      try {
        await setActiveProject(page, project.projectId);
        await page.goto("/settings");
        await observe(page, "settings switch", page.locator(".sw-switch:visible").first());
        await page.goto("/settings/task-states");
        await expect(page.getByTestId("task-states-list").locator(".sw-chip").first()).toHaveCSS("background-color", "rgb(245, 245, 244)");
        await shot(page, "settings");
        await page.goto(`/projects/${project.projectId}/log`);
        await page.getByTestId("shipslog-create-trigger").click();
        const tile = await observe(page, "shipslog new tile", page.getByTestId("create-menu-guided").locator("span:has(> svg)").first());
        expect.soft(tile.bg).toBe("rgba(0, 0, 0, 0)");
        await shot(page, "shipslog-new");
        await page.keyboard.press("Escape");
        await page.goto("/projects");
        await page.getByRole("button", { name: "Project settings", exact: true }).first().click();
        await observe(page, "project settings switch", page.getByTestId("project-settings-shared").getByRole("checkbox"));
        await expect(page.getByTestId("project-settings-actions").getByText("Bundled", { exact: true })).toBeVisible();
        await shot(page, "project-settings");
      } finally {
        await cleanupProject(request, project);
      }
    });

    test("the Inbox detail names the assistant with a link", async ({ page }) => {
      await mockInbox(page);
      await page.goto("/inbox");
      await page.getByTestId("inbox-assistant-item-title-item-1").click();
      const link = page.getByTestId("inbox-assistant-item-detail-item-1").getByRole("link", { name: "Release writer" });
      await expect(link).toHaveCSS("color", "rgb(145, 215, 203)"); // --link of the dark Leadwright form surface (leadwright-forms.css)
      await shot(page, "inbox-detail");
    });
  });
}
