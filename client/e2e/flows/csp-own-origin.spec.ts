/*
 * csp-own-origin.spec.ts - text from a repository must not make the browser load anything from a foreign host.
 * Built client on the real server (its Content-Security-Policy), real Chromium, real mermaid. Every request to a
 * host that is not this machine is routed and recorded; the two Google Fonts hosts are answered here.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, type Page } from "@playwright/test";

import { idle, PNG, say, serverBase, withChatTask } from "../helpers/chat-task";
import { cleanupProject, seedProject, setActiveProject } from "../helpers/fixtures";
import { controlled } from "../helpers/sw-page";

const FOREIGN = "https://foreign.test";
const WOFF2 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2");

const fence = (body: string) => "```mermaid\n" + body + "\n```";
/** Five diagrams that make mermaid ask for an address, then a Markdown image and an HTML image. */
const HOSTILE = [
  "probe",
  fence(`flowchart TD\n  A@{ img: "${FOREIGN}/node.png", label: "node", h: 60, w: 60 }`),
  fence(`sequenceDiagram\n  participant A as Alice\n  properties A: {"icon": "${FOREIGN}/actor.png"}\n  A->>A: hi`),
  fence(`flowchart TD\n  B["<img src='${FOREIGN}/label.png'/> label"]`),
  fence(`%%{init: {"themeCSS": ".node rect { background-image: url(${FOREIGN}/css.png); } svg { background-image: url(${FOREIGN}/css2.png); }"}}%%\nflowchart TD\n  C[theme]`),
  fence(`%%{init: {"fontFamily": "x; background-image: url(${FOREIGN}/font.png)"}}%%\nflowchart TD\n  D[font]`),
  `![markdown image](${FOREIGN}/md.png)`,
  `<img src="${FOREIGN}/html.png" alt="html image">`,
].join("\n\n");

const NORMAL = ["normal", fence("flowchart TD\n  Start[Start here] --> End[Done]"), "```ts\nconst answer: number = 42;\n```"].join("\n\n");

/** Records every request that leaves this machine; answers the font hosts, refuses the rest. */
async function watchForeign(page: Page) {
  const foreign: string[] = [];
  const fonts: string[] = [];
  await page.context().route(
    (url) => !["127.0.0.1", "localhost"].includes(url.hostname) && url.protocol.startsWith("http"),
    async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === "fonts.googleapis.com") {
        fonts.push(url.hostname);
        return route.fulfill({ contentType: "text/css", body: "@font-face{font-family:'ProbeFont';src:url(https://fonts.gstatic.com/s/probe.woff2) format('woff2')}" });
      }
      if (url.hostname === "fonts.gstatic.com") {
        fonts.push(url.hostname);
        return route.fulfill({ contentType: "font/woff2", headers: { "access-control-allow-origin": "*" }, body: await fs.readFile(WOFF2) });
      }
      foreign.push(url.href);
      return route.abort();
    },
  );
  return { foreign, fonts };
}

const violations = (page: Page) => {
  const found: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) found.push(m.text());
  });
  return found;
};

const imageWidth = (page: Page, selector: string) => page.locator(selector).evaluate((el) => (el as HTMLImageElement).naturalWidth);
/** Time for a blocked or allowed load to have been attempted. */
const settle = (page: Page) => page.waitForTimeout(2_000);

test.describe("pages load passive resources from the own server only", () => {
  // @covers FR-01.86
  test("hostile text in a 1.0 chat message reaches no foreign host; a normal diagram and code highlighting render", async ({ page, request }) => {
    test.setTimeout(120_000);
    const { foreign } = await watchForeign(page);
    await withChatTask(request, "Csp chat", true, async (taskId) => {
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, HOSTILE);
      await expect(page.getByTestId("chat-text").first()).toContainText("probe", { timeout: 20_000 });
      await idle(page);
      await expect(page.getByTestId("chat-text").first().getByTestId("smart-viewer-mermaid-loading")).toHaveCount(0, { timeout: 30_000 });
      await settle(page);
      expect(foreign).toEqual([]);

      const found = violations(page);
      await say(page, NORMAL);
      await expect(page.getByTestId("chat-text")).toHaveCount(2, { timeout: 20_000 });
      await idle(page);
      const reply = page.getByTestId("chat-text").last();
      await expect(reply.locator('[data-testid="smart-viewer-mermaid-svg"] svg')).toContainText("Start here", { timeout: 30_000 });
      await expect(reply.locator("code .hljs-keyword").first()).toBeVisible();
      expect(found.filter((v) => !v.includes("foreign.test"))).toEqual([]);
    });
  });

  // @covers FR-01.34
  test("the same text in a document reaches no foreign host; a repository image, a diagram and code render", async ({ page, request }) => {
    test.setTimeout(120_000);
    const { foreign } = await watchForeign(page);
    const project = await seedProject(request, {
      name: "Csp",
      dirName: "sw-csp-doc",
      files: { "docs/hostile.md": HOSTILE, "docs/normal.md": `${NORMAL}\n\n![repo image](shot.png)\n` },
    });
    await fs.writeFile(path.join(project.path, "docs", "shot.png"), PNG);
    try {
      await setActiveProject(page, project.projectId);
      await page.goto(`${serverBase()}/preview?projectId=${project.projectId}&path=docs/hostile.md`);
      await expect(page.getByText("probe").first()).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("smart-viewer-mermaid-loading")).toHaveCount(0, { timeout: 30_000 });
      await settle(page);
      expect(foreign).toEqual([]);

      const found = violations(page);
      await page.goto(`${serverBase()}/preview?projectId=${project.projectId}&path=docs/normal.md`);
      await expect(page.locator('[data-testid="smart-viewer-mermaid-svg"] svg')).toContainText("Start here", { timeout: 30_000 });
      await expect(page.locator("code .hljs-keyword").first()).toBeVisible();
      await expect.poll(() => imageWidth(page, 'img[alt="repo image"]')).toBeGreaterThan(0);
      await settle(page);
      expect(found).toEqual([]);
      expect(foreign).toEqual([]);
    } finally {
      await cleanupProject(request, project);
    }
  });

  // @covers FR-01.02
  test("a local HTML page keeps its stylesheet, images, inline script and Google Font; its foreign loads are refused", async ({ page, request }) => {
    test.setTimeout(90_000);
    const { foreign, fonts } = await watchForeign(page);
    const project = await seedProject(request, {
      name: "Csp html",
      dirName: "sw-csp-html",
      files: {
        "docs/page.html": [
          "<!DOCTYPE html><html><head><link rel='stylesheet' href='page.css'>",
          "<link rel='stylesheet' href='https://fonts.googleapis.com/css2?family=ProbeFont'></head><body>",
          "<h1 id='t'>Report</h1><p id='font'>font</p><img id='shot' src='shot.png' alt='shot'>",
          `<img src='${FOREIGN}/preview.png'><p id='script'>no script</p>`,
          "<script>document.getElementById('script').textContent='script ran'</script></body></html>",
        ].join(""),
        "docs/page.css": "#t{color:rgb(255,0,0)} #font{font-family:ProbeFont}",
      },
    });
    await fs.writeFile(path.join(project.path, "docs", "shot.png"), PNG);
    try {
      await setActiveProject(page, project.projectId);
      await page.goto(`${serverBase()}/preview?projectId=${project.projectId}&path=docs/page.html`);
      const frame = page.frameLocator('[data-testid="smart-viewer-html-frame"]').first();
      await expect(frame.locator("#t")).toHaveCSS("color", "rgb(255, 0, 0)", { timeout: 15_000 });
      await expect.poll(() => frame.locator("#shot").evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      await expect(frame.locator("#script")).toHaveText("script ran");
      await expect.poll(() => frame.locator("#t").evaluate(() => [...document.fonts].filter((f) => f.family.includes("ProbeFont")).map((f) => f.status))).toEqual(["loaded"]);
      await settle(page);
      expect(fonts).toEqual(["fonts.googleapis.com", "fonts.gstatic.com"]);
      expect(foreign).toEqual([]);
    } finally {
      await cleanupProject(request, project);
    }
  });

  // @covers FR-01.71
  test("a design mockup keeps its Google Font and cannot fetch or load from a foreign host", async ({ page, request }) => {
    const { foreign, fonts } = await watchForeign(page);
    const project = await seedProject(request, {
      name: "Csp design",
      dirName: "sw-csp-design",
      files: {
        ".shipwright/designs/screens/mock.html": [
          "<!DOCTYPE html><html><head><link rel='stylesheet' href='https://fonts.googleapis.com/css2?family=ProbeFont'>",
          "<link rel='stylesheet' href='mock.css'><style>#font{font-family:ProbeFont}</style></head><body>",
          `<p id='font'>font</p><img src='${FOREIGN}/mock.png'><p id='fetch'>pending</p>`,
          `<script>fetch('${FOREIGN}/data').then(function(){document.getElementById('fetch').textContent='sent'},function(){document.getElementById('fetch').textContent='blocked'})</script></body></html>`,
        ].join(""),
        ".shipwright/designs/screens/mock.css": "#font{color:rgb(255,0,0)}",
      },
    });
    try {
      await page.goto(`${serverBase()}/api/external/projects/${project.projectId}/designs/screens/mock.html`);
      await expect(page.locator("#fetch")).toHaveText("blocked");
      await expect(page.locator("#font")).toHaveCSS("color", "rgb(255, 0, 0)");
      await expect.poll(() => page.evaluate(() => [...document.fonts].filter((f) => f.family.includes("ProbeFont")).map((f) => f.status))).toEqual(["loaded"]);
      await settle(page);
      expect(fonts).toEqual(["fonts.googleapis.com", "fonts.gstatic.com"]);
      expect(foreign).toEqual([]);
    } finally {
      await cleanupProject(request, project);
    }
  });

  // @covers FR-01.38
  test("the documents panel of the ship's log shows a repository image and reaches no foreign host", async ({ page, request }) => {
    const { foreign } = await watchForeign(page);
    const doc = ".shipwright/agent_docs/architecture.md";
    const project = await seedProject(request, {
      name: "Csp panel",
      dirName: "sw-csp-panel",
      files: { [doc]: `# Architecture\n\n![repo image](shot.png)\n\n![remote](${FOREIGN}/panel.png)\n` },
    });
    await fs.writeFile(path.join(project.path, ".shipwright", "agent_docs", "shot.png"), PNG);
    const found = violations(page);
    try {
      await setActiveProject(page, project.projectId);
      await page.goto(`${serverBase()}/projects/${project.projectId}/log`);
      await page.getByTestId(`shipslog-doc-${doc}`).click();
      await expect.poll(() => imageWidth(page, 'img[alt="repo image"]')).toBeGreaterThan(0);
      await settle(page);
      expect(foreign).toEqual([]);
      expect(found.filter((v) => !v.includes("foreign.test"))).toEqual([]);
    } finally {
      await cleanupProject(request, project);
    }
  });

  // @covers FR-01.86
  test("a chat attachment (blob:) and the backdrop show", async ({ page, request }) => {
    test.setTimeout(90_000);
    const { foreign } = await watchForeign(page);
    const found = violations(page);
    await withChatTask(request, "Csp attachment", true, async (taskId) => {
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await page.locator('input[type="file"]').first().setInputFiles({ name: "att.png", mimeType: "image/png", buffer: PNG });
      const thumb = page.locator("img.chat-thumb").first();
      await expect(thumb).toHaveAttribute("src", /^blob:/);
      await expect.poll(() => thumb.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    });
    await page.goto(`${serverBase()}/settings`);
    await expect.poll(() => imageWidth(page, ".scene-bg img")).toBeGreaterThan(0);
    await settle(page);
    expect(found).toEqual([]);
    expect(foreign).toEqual([]);
  });
});

test.describe("the stored shell of the service worker", () => {
  test.use({ serviceWorkers: "allow" });

  // @covers FR-01.38
  test("keeps the policy when the server cannot be reached", async ({ page, context }) => {
    test.setTimeout(90_000);
    await controlled(page, `${serverBase()}/`);
    const online = (await page.goto(`${serverBase()}/settings`))!;
    const policy = online.headers()["content-security-policy"];
    expect(policy).toContain("img-src 'self' data: blob:");
    await context.setOffline(true);
    try {
      const offline = (await page.goto(`${serverBase()}/settings`))!;
      await expect(page.getByTestId("offline-banner")).toBeVisible();
      expect(offline.headers()["content-security-policy"]).toBe(policy);
    } finally {
      await context.setOffline(false);
    }
  });
});
