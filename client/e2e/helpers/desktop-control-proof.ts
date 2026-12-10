import { expect, type Locator, type Page } from "@playwright/test";
import path from "node:path";

const shots = process.env.DESKTOP_CONTROLS_SHOTS;

export async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let step = 0; step < 80; step++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((el) => el === document.activeElement)) break;
  }
  await expectTealFocus(target);
}

export async function expectTealFocus(target: Locator) {
  await expect(target).toBeFocused();
  const ring = await target.evaluate((el) => {
    const css = getComputedStyle(el);
    return `${css.outlineStyle === "none" || parseFloat(css.outlineWidth) <= 0 ? "" : css.outlineColor} ${css.boxShadow}`;
  });
  expect(ring, "keyboard focus uses a visible teal outline or shadow").toMatch(/(?:14, 122, 107|94, 214, 193|53, 184, 164|65, 201, 176)/);
}

export async function verifyForcedColorFocus(target: Locator) {
  await expectTealFocus(target);
  await target.page().emulateMedia({ forcedColors: "active" });
  try {
    await expect(target).toBeFocused();
    await expect(target).toHaveCSS("outline-style", "solid");
    await expect(target).toHaveCSS("outline-color", await target.evaluate((el) => getComputedStyle(el).color));
  } finally {
    await target.page().emulateMedia({ forcedColors: "none" });
  }
}

export async function expectControlContrast(target: Locator, kind: "segment" | "switch") {
  const contrast = await target.evaluate((el, kind) => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    const luminance = (color: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const channels = Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3).map((c) => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
    };
    const css = getComputedStyle(el);
    if (kind === "switch" && (parseFloat(css.borderTopWidth) === 0 || css.borderTopStyle === "none")) return 1;
    const fg = luminance(kind === "segment" ? css.outlineColor : css.borderTopColor);
    const backgrounds = kind === "segment"
      ? [css.backgroundColor, getComputedStyle(el.closest('[role="radiogroup"]')!).backgroundColor]
      : [css.getPropertyValue("--color-surface").trim()];
    return Math.min(...backgrounds.map((color) => {
      const bg = luminance(color);
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    }));
  }, kind);
  expect(contrast, `${kind} boundary contrast`).toBeGreaterThanOrEqual(3);
}

export async function verifySelectKeyboard(page: Page, select: Locator) {
  await tabTo(page, select);
  const values = await select.evaluate((el: HTMLSelectElement) =>
    Array.from(el.options).filter((o) => !o.disabled && !o.hidden).map((o) => o.value));
  expect(values.length, "keyboard test needs two enabled options").toBeGreaterThan(1);
  const initial = await select.inputValue();
  const next = values[0] === initial ? values[1]! : values[0]!;
  await page.keyboard.press(values[0] === initial ? "ArrowDown" : "Home");
  await expect(select).toHaveValue(next);
  await expect(select).toBeFocused();
}

async function expectTouchSelectSize(select: Locator) {
  const size = await select.boundingBox();
  const name = await select.getAttribute("aria-label");
  console.log(`${name} ${select.page().viewportSize()!.width}px: ${size?.width} × ${size?.height}px`);
  expect.soft(size?.width, `${name} touch width`).toBeGreaterThanOrEqual(44);
  expect.soft(size?.height, `${name} touch height`).toBeGreaterThanOrEqual(44);
}

export async function verifyInitialAssistantApprover(page: Page, approver: Locator, touch: boolean) {
  await expect(approver).toHaveValue("you");
  if (touch) await expectTouchSelectSize(approver);
  await verifySelectKeyboard(page, approver);
}

export async function openAssistantWakeEdit(page: Page) {
  await page.route("**/api/org/assistants/wake-options?for=recorder", (route) => route.fulfill({
    json: { options: [{ type: "task_done", from: null, label: "A task is done", sourceStatus: null }] },
  }));
  await page.goto("/org/assistants/recorder");
  await page.getByRole("button", { name: "Edit wakes", exact: true }).click();
  return page.getByTestId("assistant-edit-dialog-wake-output");
}

export async function verifyAssistantWakeSelects(page: Page, dialog: Locator, touch: boolean) {
  const schedule = dialog.getByRole("combobox", { name: "Schedule", exact: true });
  const event = dialog.getByRole("combobox", { name: "Event", exact: true });
  await expect(schedule).toHaveValue("weekdays-8");
  await expect(event).toBeDisabled();
  await verifySelectKeyboard(page, schedule);
  await page.keyboard.press("End");
  await expect(schedule).toHaveValue("hourly");
  await expectTealFocus(schedule);
  if (touch) await expectTouchSelectSize(schedule);

  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByTestId("assistant-wizard-wake-schedule")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(dialog.getByTestId("assistant-wizard-wake-event")).toBeChecked();
  await expect(schedule).toBeDisabled();
  await expect(event).toBeEnabled();
  await expect(event).toHaveValue("");
  await verifySelectKeyboard(page, event);
  await expect(event).toHaveValue("task_done|");
  await expectTealFocus(event);
  if (touch) await expectTouchSelectSize(event);
  const eventLabel = event.locator("..").locator(".sw-select-value");
  await expect(eventLabel).toHaveText("A task is done");
  const enabledColor = await eventLabel.evaluate((el) => getComputedStyle(el).color);
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByTestId("assistant-wizard-wake-event")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(event).toBeDisabled();
  await expect(eventLabel).not.toHaveCSS("color", enabledColor);
}

export async function provideBundledProfiles(page: Page) {
  // Supply choices without requiring the bundled-profile resolver on the host.
  await page.route(/\/api\/stack-profiles(?:\?.*)?$/, async (route) => {
    const profiles = ["python", "vite-hono"].map((profile) => ({ name: profile, source: "bundled", path: `profiles/${profile}.json`, valid: true, error: null, description: null }));
    await route.fulfill({ json: { status: "ok", report: { contract_version: 1, profiles, warnings: [], searched: [] } } });
  });
}

export async function verifyReminderMailFormat(page: Page, format: Locator) {
  await expect(format).toHaveValue("both");
  await expect(format.locator("option")).toHaveCount(3);
  await verifyWrappedSelect(page, format, "Both: one mail per item and a daily summary", "reminder-mail-format");
}

export async function verifyForcedColorSelect(page: Page, select: Locator, label: string) {
  await page.emulateMedia({ forcedColors: "active" });
  await expect(select).toHaveCSS("appearance", "auto");
  const value = select.locator("..").locator(".sw-select-value");
  await expect(value).toBeVisible();
  await expect(value).toHaveText(label);
  const [fieldBounds, valueBounds] = await Promise.all([select.boundingBox(), value.boundingBox()]);
  expect(valueBounds!.y).toBeGreaterThanOrEqual(fieldBounds!.y + fieldBounds!.height - 1);
  await page.emulateMedia({ forcedColors: "none" });
}

export async function verifyPersistedSettingsSelect(page: Page, select: Locator) {
  await tabTo(page, select);
  const initial = await select.inputValue();
  const move = async (key: string) => {
    const saved = page.waitForResponse((r) => r.request().method() === "PUT" && new URL(r.url()).pathname === "/api/settings");
    await page.keyboard.press(key);
    expect((await saved).ok()).toBe(true);
  };
  const atEnd = await select.evaluate((el: HTMLSelectElement) => el.selectedIndex === el.options.length - 1);
  await move(atEnd ? "ArrowUp" : "ArrowDown");
  await expect(select).not.toHaveValue(initial);
  await expectTealFocus(select);
  await move(atEnd ? "ArrowDown" : "ArrowUp");
  await expect(select).toHaveValue(initial);
}

export async function verifyWrappedSelect(page: Page, select: Locator, label: string, name = "assistant-approver") {
  const selected = select.locator("option:checked");
  await expect(selected).toHaveText(label);
  await expect(select).toHaveCSS("appearance", "none");
  const wrap = select.locator("..").locator(".sw-select-value");
  await expect(wrap).toBeVisible();
  await expect(wrap).toHaveText(label);
  const fit = await wrap.evaluate((el) => {
    const bounds = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    const lines = Array.from(range.getClientRects());
    const native = el.parentElement!.querySelector("select")!.getBoundingClientRect();
    return { lines: lines.length, spare: Math.min(...lines.map((line) =>
      Math.min(line.left - bounds.left - parseFloat(css.paddingLeft), bounds.right - parseFloat(css.paddingRight) - line.right))),
    inside: bounds.top >= native.top && bounds.bottom <= native.bottom && bounds.right <= innerWidth };
  });
  expect(fit.inside, "full label stays inside the field and viewport").toBe(true);
  expect(fit.spare, "each line clears the chevron and field padding").toBeGreaterThanOrEqual(-1);
  if (page.viewportSize()!.width === 390) expect(fit.lines).toBeGreaterThan(1);
  console.log(`${name} ${page.viewportSize()!.width}px: ${fit.lines} line(s), minimum horizontal clearance ${fit.spare.toFixed(2)}px`);
  await capture(page, name, wrap);
}

export async function capture(page: Page, name: string, target: Locator) {
  await expect(target.first()).toBeVisible();
  const rows = await target.evaluateAll((elements) => elements.filter((el) => el.checkVisibility()).map((el) => {
    const css = getComputedStyle(el);
    const active = el.querySelector('[aria-checked="true"], [aria-selected="true"]');
    const value = el instanceof HTMLSelectElement ? el.selectedOptions[0]?.text : undefined;
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    const wrapped = el.nextElementSibling?.matches(".sw-select-value") ? el.nextElementSibling : null;
    const spare = value && wrapped ? (() => {
      const range = document.createRange();
      range.selectNodeContents(wrapped);
      const style = getComputedStyle(wrapped);
      const right = wrapped.getBoundingClientRect().right - parseFloat(style.paddingRight);
      return Math.min(...Array.from(range.getClientRects(), (line) => right - line.right)) + 1;
    })() : value ? el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - ctx.measureText(value).width : null;
    return {
      id: el.getAttribute("data-testid") ?? el.id,
      tag: el.tagName, height: el.getBoundingClientRect().height, width: el.getBoundingClientRect().width,
      background: css.backgroundColor, selected: active ? getComputedStyle(active).backgroundColor : null,
      appearance: css.appearance, outline: `${css.outlineStyle} ${css.outlineColor}`, arrow: css.backgroundImage !== "none", spare,
    };
  }));
  expect(rows.length, `${name} controls`).toBeGreaterThan(0);
  for (const row of rows) {
    const control = `${name}: ${row.id}`;
    if (row.selected !== null) {
      expect(row.background, `${control} track`).toBe("rgb(231, 229, 228)");
      expect(row.selected, `${control} active segment`).toBe("rgb(255, 255, 255)");
    } else if (row.tag === "INPUT") {
      expect(row.appearance, `${control} switch`).toBe("none");
      expect(row.height, `${control} switch track`).toBe(31);
    } else if (row.tag === "SELECT") {
      expect(row.appearance, `${control} select`).toBe("none");
      expect(row.arrow, `${control} chevron`).toBe(true);
      if (row.spare !== null) expect(row.spare, `${control} selected text fits`).toBeGreaterThanOrEqual(0);
    }
    if (name === "edit-task-close") expect(row.outline).toBe("solid rgb(14, 122, 107)");
  }
  const selects = rows.filter((row) => row.tag === "SELECT");
  if (selects.length && await page.evaluate(() => matchMedia("(pointer: coarse)").matches)) {
    const width = Math.min(...selects.map((row) => row.width));
    const height = Math.min(...selects.map((row) => row.height));
    const small = selects.filter((row) => row.width < 44 || row.height < 44);
    console.log(`Touch scan ${page.viewportSize()!.width}px ${name}: ${selects.length} selects, minimum ${width} × ${height}px${small.length ? `; below floor: ${small.map((row) => row.id || `${row.width} × ${row.height}`).join(", ")}` : ""}`);
  }
  const buttons = rows.filter((row) => row.tag === "BUTTON" || row.tag === "A");
  if (["org", "assistant-edit", "markdown-edit"].includes(name)) {
    expect(buttons).toHaveLength(name === "org" ? 3 : 2);
    for (const button of buttons) expect(button.height, `${name}: ${button.id} height`).toBeCloseTo(buttons[0]!.height, 2);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name} horizontal overflow`).toBeLessThanOrEqual(1);
  if (shots) await page.screenshot({ path: path.join(shots, `${page.viewportSize()!.width}-${name}.png`), animations: "disabled" });
}

export async function verifySegmentKeyboard(page: Page, group: Locator) {
  const selected = group.getByRole("radio", { checked: true });
  await expect(selected).toHaveCount(1);
  const label = await selected.innerText();
  await tabTo(page, selected);
  await page.keyboard.press("ArrowRight");
  await expectTealFocus(selected);
  await expect(selected).not.toHaveText(label);
  await expect(selected).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("ArrowLeft");
  await expectTealFocus(selected);
  await expect(selected).toHaveText(label);
  await expect(group).toBeVisible();
}

export async function verifySwitchKeyboard(page: Page, box: Locator, name: RegExp, checked: boolean) {
  await expect(box).toHaveAccessibleName(name);
  await expect(box).toBeChecked({ checked });
  if (!checked) await expectControlContrast(box, "switch");
  await tabTo(page, box);
  await page.keyboard.press("Space");
  await expect(box).toBeChecked({ checked: !checked });
  if (checked) await expectControlContrast(box, "switch");
  await expectTealFocus(box);
  await expect(box).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Space");
  await expect(box).toBeChecked({ checked });
}
