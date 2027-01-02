import { expect, type Page } from "@playwright/test";
import { capture, expectTealFocus, provideBundledProfiles, tabTo, verifyPersistedSettingsSelect, verifyReminderMailFormat, verifySelectKeyboard, verifySwitchKeyboard, verifyTerminalAppearance } from "./desktop-control-proof";
import { captureEach, controlSettingsGroups, settingsControls } from "./desktop-control-screenshots";

export async function verifySettingsControls(page: Page) {
  await provideBundledProfiles(page);
  for (const group of controlSettingsGroups) {
    await page.goto(`/settings/${group}`);
    const targets = settingsControls(page, group);
    if (group === "task-states") {
      await expect(page.getByTestId(/^task-state-builtin-/).first()).toBeVisible();
      if (!(await targets.count())) await page.getByTestId("task-state-add").click();
    }
    if (group === "stack-profiles") await expect(page.getByTestId("stack-profiles-from")).toBeVisible();
    await expect(targets.first()).toBeVisible();
    await captureEach(targets, `settings-${group}`);
    await capture(page, `settings-${group}`, targets);
    if (group === "reminder-mail") {
      await verifySwitchKeyboard(page, page.getByTestId("reminder-mail-enabled"), /^Send reminder mail$/, false);
      await verifySwitchKeyboard(page, page.getByTestId("reminder-mail-summary-empty"), /^Send the summary even when nothing is due$/, false);
      await verifyReminderMailFormat(page, page.locator("#reminder-mail-format"));
      await verifySelectKeyboard(page, page.locator("#reminder-mail-summary-time"));
      await verifySelectKeyboard(page, page.locator("#reminder-mail-interval"));
    }
    if (group === "clients") await verifySettingsRuntime(page);
    if (group === "codex") await verifyPersistedSettingsSelect(page, page.getByTestId("settings-codex-integration-mode-select"));
    if (group === "claude") await verifyTerminalAppearance(page, page.getByTestId("settings-terminal-appearance-select"));
    if (group === "terminal") {
      await verifySwitchKeyboard(page, page.getByTestId("settings-terminal-gpu-checkbox"), /^Use GPU acceleration(?: Off by default\..+)?$/, false);
    }
    if (group === "task-states") for (const select of await page.getByTestId(/^task-state-color-/).all()) await verifySelectKeyboard(page, select);
    if (group === "standalone-view") await verifySwitchKeyboard(page, page.getByTestId("standalone-view-toggle"), /^Hide Triage and Ship's Log$/, false);
  }
}

async function verifySettingsRuntime(page: Page) {
  const runtime = page.getByRole("radiogroup", { name: "Runtime" });
  const claude = runtime.getByRole("radio", { name: "Claude" });
  const codex = runtime.getByRole("radio", { name: "Codex" });
  const saved = () => page.waitForResponse((response) =>
    response.request().method() === "PUT" && new URL(response.url()).pathname === "/api/settings"
  );
  await expect(claude).toBeChecked();
  await tabTo(page, claude);
  await page.keyboard.press("ArrowRight");
  await expectTealFocus(codex);
  await expect(claude).toBeChecked();
  const keyboardSave = saved();
  await page.keyboard.press("Enter");
  expect((await keyboardSave).ok()).toBe(true);
  await page.reload();
  await expect(codex).toBeChecked();
  const pointerSave = saved();
  await claude.click();
  expect((await pointerSave).ok()).toBe(true);
  await page.reload();
  await expect(claude).toBeChecked();
  await verifyPersistedSettingsSelect(page, page.getByTestId("settings-codex-availability-select"));
}
