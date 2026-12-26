import { test, expect } from "@playwright/test";

// Exercises the actual lazy Vite chunks, as well as raw HTML parsing and sanitization.
const document = [
  "# Release workflow",
  "",
  "Review **changes** before publishing.",
  "",
  '<p><strong>Approved markup</strong> and non-BMP Unicode: 🚀.</p>',
  "",
  '<a id="workflow"></a><script>window.__unsafeMarkdown = true</script>',
  "",
  "| Step | Owner |",
  "| --- | --- |",
  "| Review | Operator |",
  "",
  "```mermaid",
  "flowchart TD",
  "  A[Draft] --> B[Review] --> C[Publish]",
  "```",
].join("\n");

for (const [width, height] of [[390, 844], [820, 1180], [1180, 820], [1440, 900]]) {
  test.describe(`Document dependency rendering at ${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 1440 });

    test("renders sanitized Markdown and the real Mermaid diagram", async ({ page }, testInfo) => {
      await page.route("**/api/external/projects/**/file**", route => route.fulfill({
        status: 200,
        contentType: "text/markdown; charset=utf-8",
        body: document,
      }));
      await page.goto("/preview?projectId=proj-x&path=release.md");
      const preview = page.getByTestId("document-markdown");
      await expect(preview.getByRole("heading", { name: "Release workflow" })).toBeVisible();
      await expect(preview.locator("strong", { hasText: "Approved markup" })).toBeVisible();
      await expect(preview).toContainText("🚀");
      await expect(preview.locator('a[id$="workflow"]')).toHaveCount(1);
      await expect(preview.locator("script")).toHaveCount(0);
      await expect(preview.getByRole("cell", { name: "Operator" })).toBeVisible();
      await expect(preview.getByTestId("smart-viewer-mermaid-error")).toHaveCount(0);
      const svg = preview.getByTestId("smart-viewer-mermaid-svg").locator("svg");
      await expect(svg).toBeVisible({ timeout: 20_000 });
      await expect(svg).toContainText("Review");
      await expect(svg).toContainText("Publish");
      await svg.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath("markdown-mermaid.png") });
    });
  });
}
