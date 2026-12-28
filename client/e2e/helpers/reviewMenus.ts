// @covers FR-01.87
import { expect, type Page, type TestInfo } from "@playwright/test";

export async function exerciseReviewMenus(page: Page, info: TestInfo, touch: boolean) {
  const editor = page.getByTestId("review-rules-editor");
  const reviewer = editor.getByRole("button", { name: "Reviewer", exact: true });
  const scope = editor.getByRole("button", { name: "When is this review required?" });
  const menu = page.getByRole("menu");
  const option = (name: string) => menu.getByRole("menuitemradio", { name, exact: true });
  const capture = (name: string) => page.screenshot({
    path: info.outputPath("rules-" + page.viewportSize()?.width + "-" + name + ".png"),
    animations: "disabled",
  });

  await capture("editor");
  if (touch) await reviewer.tap();
  else await reviewer.click();
  await expect(option("UX/UI Designer")).toBeChecked();
  // The shared reduced-motion floor allows 0.01ms transitions to dispatch completion events.
  expect(await menu.evaluate(el => el.getAnimations().every(a => Number(a.effect?.getComputedTiming().endTime) <= 1))).toBe(true);
  expect(await menu.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await capture("reviewer");
  if (touch) {
    expect((await option("Content Creator").boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await option("Content Creator").tap();
  } else await option("Content Creator").click();
  await expect(reviewer).toHaveText("Content Creator");

  // Use a mouse on the same touch viewport, then return to the original reviewer.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await reviewer.click();
  await expect(menu).toHaveCSS("animation-name", "motion-fade-up");
  await reviewer.click();
  await expect(menu).toHaveCount(0);
  await reviewer.click();
  await option("UX/UI Designer").click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(reviewer).toHaveText("UX/UI Designer");
  if (touch) await scope.tap();
  else await scope.click();
  await expect(option("Selected file extensions")).toBeChecked();
  await capture("scope");
  if (touch) await option("Selected file extensions").tap();
  else await option("Selected file extensions").click();
  await expect(menu).toHaveCount(0);
  await expect(editor.getByLabel(/File extensions/)).toHaveValue("svg, png");
  await scope.press("Enter");
  await expect(option("Every output")).toBeFocused();
  await page.keyboard.press("End");
  await expect(option("Declared result types")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(editor.getByLabel(/Result types/)).toBeVisible();
  await scope.press("ArrowDown");
  await expect(option("Declared result types")).toBeChecked();
  await expect(option("Every output")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(scope).toBeFocused();
  await expect(menu).toHaveCount(0);

  await editor.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Edit review rules" }).click();
  await expect(editor.getByLabel(/File extensions/)).toHaveValue("svg, png");
}
