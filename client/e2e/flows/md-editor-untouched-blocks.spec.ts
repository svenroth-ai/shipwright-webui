/*
 * Spec — saving from the markdown editor changes only what the user changed
 * (iterate-2026-12-07-markdown-save-fidelity, FR-01.35). Real Chromium, real
 * TipTap; only the file GET/PUT are mocked, so the PUT body is the saved bytes.
 */

import { test, expect, type Page } from "@playwright/test";

import { NL } from "./markdown-editor.fixtures";

const LINES = [
  "# Title",
  "",
  "A paragraph that was hard",
  "wrapped by its author.",
  "",
  "Use [brackets] and snake_case_names here.",
  "",
  "~~~bash",
  "echo hi",
  "~~~",
  "",
  "* star item",
  "  * nested star",
  "",
  "<!-- keep me -->",
  "",
  "Inline <!-- note --> comment and <example>tag</example> text.",
  "",
  "|a|b|",
  "|---|---|",
  "|1_x|2|",
  "",
  "Last paragraph.",
  "",
];

async function mockDoc(page: Page, body: string): Promise<{ putBody: string | null }> {
  const captured: { putBody: string | null } = { putBody: null };
  await page.route("**/api/external/projects/**/file**", async (route) => {
    if (route.request().method() === "PUT") {
      captured.putBody = route.request().postData();
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ written: true, fingerprint: "sha256:u2", size: body.length }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "text/markdown; charset=utf-8",
      headers: { ETag: '"sha256:u1"' },
      body,
    });
  });
  return captured;
}

test.describe("@smoke markdown editor keeps untouched blocks (FR-01.35)", () => {
  for (const [name, eol] of [
    ["LF", NL],
    ["CRLF", String.fromCharCode(13) + NL],
  ]) {
    // @covers FR-01.35
    test(`${name}: no edit = No changes, one edit = one changed line`, { tag: ["@FR-01.35"] }, async ({ page }, testInfo) => {
      const doc = LINES.join(eol);
      const captured = await mockDoc(page, doc);
      await page.goto("/preview?projectId=proj-x&path=notes.md");
      await page.getByTestId("smart-viewer-edit").click();
      const surface = page.getByTestId("md-editor-surface");
      await expect(surface).toContainText("Last paragraph.");

      await page.getByTestId("md-editor-review").click();
      await expect(page.getByTestId("markdown-diff-summary")).toHaveText("No changes");
      await expect(page.getByTestId("md-editor-save")).toBeDisabled();
      await page.getByTestId("md-editor-back").click();

      await surface.getByText("Last paragraph.").click();
      await page.keyboard.press("End");
      await page.keyboard.type(" EDITED");
      await page.getByTestId("md-editor-review").click();
      await expect(page.locator('[data-diff-kind="add"]')).toHaveCount(1);
      await expect(page.locator('[data-diff-kind="del"]')).toHaveCount(1);
      await page.screenshot({ path: testInfo.outputPath(`md-editor-untouched-${name}.png`), fullPage: true });

      await page.getByTestId("md-editor-save").click();
      await expect(page.getByTestId("markdown-editor-modal")).toBeHidden();
      expect(captured.putBody).toBe(doc.replace("Last paragraph.", "Last paragraph. EDITED"));
    });
  }
});
