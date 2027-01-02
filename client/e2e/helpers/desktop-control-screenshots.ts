import { expect, type Locator, type Page } from "@playwright/test";
import path from "node:path";

const shots = process.env.DESKTOP_CONTROLS_SHOTS;

export async function captureVisible(target: Locator, name: string) {
  if (!shots) return;
  const page = target.page();
  await target.evaluate((el) => el.scrollIntoView({ block: "center", inline: "nearest" }));
  await expect(target, name).toBeInViewport({ ratio: 0.99 });
  await expect.poll(() => target.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return [y + 2, y + height / 2, y + height - 2].every((row) => {
      const hit = document.elementFromPoint(x + width / 2, row);
      return hit === el || el.contains(hit);
    });
  }), { message: `${name}: field is not covered by a sticky bar or overlay` }).toBe(true);
  await page.screenshot({ path: path.join(shots, `${page.viewportSize()!.width}-${name}.png`), animations: "disabled" });
}

export async function captureEach(targets: Locator, name: string) {
  if (!shots) return;
  const controls = await targets.filter({ visible: true }).all();
  expect(controls.length, name).toBeGreaterThan(0);
  for (const [i, control] of controls.entries()) {
    const id = await control.getAttribute("data-testid") ?? await control.getAttribute("id");
    await captureVisible(control, `${name}-${id || i + 1}`);
  }
}

const settingsCards = {
  "reminder-mail": ["settings-reminder-mail", "input[type=checkbox], select"],
  "task-states": ["task-states-card", "select"],
  "terminal": ["settings-terminal", "input[type=checkbox], select"],
  "standalone-view": ["standalone-view-card", "input[type=checkbox]"],
  "claude": ["settings-claude", "input[type=checkbox], select"],
  "clients": ["settings-clients", "[role=radiogroup], select"],
  "codex": ["settings-codex", "select"],
  "stack-profiles": ["settings-stack-profiles", "select"],
} as const;

export const controlSettingsGroups = Object.keys(settingsCards) as Array<keyof typeof settingsCards>;

export function settingsControls(page: Page, group: keyof typeof settingsCards) {
  const [card, selector] = settingsCards[group];
  return page.getByTestId(card).locator(selector);
}

export async function provideProjectModelDefaults(page: Page) {
  await page.route("**/api/external/projects/*/model-config", (route) => route.fulfill({ json: {
    tiers: {
      plan_review: { tier: "sonnet", source: "project_config" },
      review: { tier: "opus", source: "project_config" },
      finalization: { tier: "sonnet", source: "project_config" },
      execution: { tier: "sonnet", source: "project_config" },
    },
  } }));
}

export async function expectOutlinedSelect(select: Locator) {
  await expect(select).toHaveCSS("border-top-style", "solid");
  await expect(select).toHaveCSS("border-top-width", "1px");
  await expect(select).not.toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await expect(select).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(select).not.toHaveCSS("border-top-left-radius", "0px");
}
