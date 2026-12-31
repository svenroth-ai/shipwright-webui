/*
 * mermaid-zoom-pan.spec.ts - a large, nested diagram is usable: a capped box that scrolls both ways and starts at the
 * first node, zoom and drag without drawing again, full screen width, and the reason plus the source over a limit.
 * The diagrams are generated here. Set SHOT_DIR to keep screenshots.
 */
import { test, expect, type Page } from "@playwright/test";

import { cleanupProject, seedProject, setActiveProject, type SeededProject } from "../helpers/fixtures";
import { idle, say, serverBase, withChatTask } from "../helpers/chat-task";

/** A lineage of `nodes` tables in six layers (nested boxes), each fed by up to two tables of the layer before. */
function lineage(nodes: number): string {
  const layers = ["Source", "Staging", "Keys", "Transform", "Model", "Mart"];
  const per = Math.ceil(nodes / layers.length);
  const lines = ["flowchart LR"];
  const edges: string[] = [];
  layers.forEach((layer, l) => {
    lines.push(`subgraph L${l}["${layer} layer"]`, `subgraph S${l}["${layer} schema"]`);
    for (let i = l * per; i < Math.min(nodes, (l + 1) * per); i++) {
      lines.push(`N${i}["${layer.toUpperCase()}_TABLE_${String(i).padStart(3, "0")}<br/>load job ${i}"]`);
      if (l > 0) edges.push(`N${i - per} -->|load| N${i}`, `N${(l - 1) * per + ((i + 3) % per)} --> N${i}`);
    }
    lines.push("end", "end");
  });
  return [...lines, ...edges].join("\n");
}

const fence = (body: string) => "```mermaid\n" + body + "\n```";
const OVER_EDGES = ["flowchart LR", ...Array.from({ length: 520 }, (_, i) => `A${i} --> A${i + 1}`)].join("\n");
const SIZES = [30, 100, 300];

let project: SeededProject;
test.beforeAll(async ({ request }) => {
  project = await seedProject(request, {
    name: "Diagrams",
    dirName: "sw-mermaid-zoom",
    files: {
      "docs/seq.md": `# Sequence\n\n${fence("sequenceDiagram\n  participant Loader\n  participant Mart\n  Loader->>Mart: load premiums\n  Note over Mart: nightly\n  Mart-->>Loader: done")}\n`,
      "docs/git.md": `# Git\n\n${fence('gitGraph\n  commit id: "start"\n  branch load\n  commit id: "keys"\n  checkout main\n  merge load\n  commit id: "mart"')}\n`,
      "docs/forest.md": `# Own theme\n\n${fence('%%{init: {"theme": "forest"}}%%\nflowchart LR\n  subgraph S[Source]\n    A --> B\n  end')}\n`,
      "docs/code.md": `# Code\n\n${"```"}ts\nconst a = 1;\n${"```"}\n\n${fence("flowchart LR\n  A --> B")}\n`,
      ...Object.fromEntries(SIZES.map((n) => [`docs/l${n}.md`, `# Lineage ${n}\n\n${fence(lineage(n))}\n\nAfter the diagram.\n`])),
      "docs/l100.mmd": lineage(100),
      "docs/over.md": `# Over\n\n${fence(OVER_EDGES)}\n`,
      "docs/pie.md": `# Pie\n\n${fence('pie showData\n  title Rows by layer\n  "Source" : 40\n  "Staging" : 30\n  "Mart" : 30')}\n`,
      "docs/mind.md": `# Mind\n\n${fence("mindmap\n  root((warehouse))\n    Source\n      Contracts\n    Mart\n      Premiums")}\n`,
    },
  });
});
test.afterAll(async ({ request }) => {
  await cleanupProject(request, project);
});

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
}
async function open(page: Page, file: string) {
  await setActiveProject(page, project.projectId);
  await page.goto(`${serverBase()}/preview?projectId=${project.projectId}&path=docs/${file}`);
}
const viewport = (page: Page) => page.getByTestId("smart-viewer-mermaid-viewport");
const state = (page: Page) =>
  viewport(page).evaluate((vp) => {
    const box = vp.getBoundingClientRect();
    const svg = vp.querySelector("svg")!.getBoundingClientRect();
    const first = vp.querySelector('g.node[id*="-N0-"]')!.getBoundingClientRect();
    return {
      left: vp.scrollLeft,
      top: vp.scrollTop,
      width: box.width,
      height: box.height,
      screen: window.innerHeight,
      screenWidth: window.innerWidth,
      svgWidth: svg.width,
      scrolls: { x: vp.scrollWidth > vp.clientWidth, y: vp.scrollHeight > vp.clientHeight },
      firstSeen: first.left < box.right && first.right > box.left && first.top < box.bottom && first.bottom > box.top,
      same: (vp.querySelector("svg") as SVGSVGElement & { kept?: boolean }).kept === true,
      // How far the first node sits from the top left corner of the box, and whether the drawing can scroll further.
      firstAt: { x: first.left - box.left, y: first.top - box.top },
      atEnd: { x: vp.scrollLeft >= vp.scrollWidth - vp.clientWidth - 1, y: vp.scrollTop >= vp.scrollHeight - vp.clientHeight - 1 },
    };
  });
const CODE_BLOCK = "rgb(31, 41, 55)";
/** The backgrounds from the diagram up to the text it sits in: none may be the dark code block. */
async function noDarkFrame(page: Page, box = page.getByTestId("smart-viewer-mermaid").first()) {
  const dark = await box.evaluate((el) => {
    const found: string[] = [];
    for (let n: Element | null = el; n && !n.classList.contains("markdown-body"); n = n.parentElement) {
      const c = getComputedStyle(n).backgroundColor;
      const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?/.exec(c);
      if (m && Number(m[4] ?? 1) > 0.5 && +m[1] + +m[2] + +m[3] < 300) found.push(`${n.tagName} ${c}`);
      if (n.tagName === "PRE") break;
    }
    return found;
  });
  expect(dark).toEqual([]);
}
/** Frame times while `steps` run, one step per animation frame. */
const frames = (page: Page, kind: "zoom" | "pan") =>
  viewport(page).evaluate(async (vp, what) => {
    const box = vp.getBoundingClientRect();
    const times: number[] = [];
    let last = await new Promise<number>((r) => requestAnimationFrame(r));
    for (let i = 0; i < 30; i++) {
      if (what === "zoom") vp.dispatchEvent(new WheelEvent("wheel", { deltaY: i % 10 < 5 ? -60 : 60, ctrlKey: true, clientX: box.left + 100, clientY: box.top + 100, bubbles: true, cancelable: true }));
      else vp.scrollBy(40, 20);
      const now = await new Promise<number>((r) => requestAnimationFrame(r));
      times.push(now - last);
      last = now;
    }
    times.sort((a, b) => a - b);
    return { median: Math.round(times[15]), worst: Math.round(times[29]) };
  }, kind);

for (const [label, size] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  test.describe(`large diagrams, ${label}`, { tag: ["@FR-01.02"] }, () => {
    test.use({ viewport: size, hasTouch: label === "phone" });

    for (const nodes of SIZES) {
      const tag = label === "desktop" && nodes === 30 ? ["@smoke"] : [];
      test(`${nodes} nodes: capped box, first node in view, zoom and drag move it without drawing again`, { tag }, async ({ page }) => {
        test.setTimeout(180_000);
        await open(page, `l${nodes}.md`);
        await expect(viewport(page).locator("svg")).toBeVisible({ timeout: 90_000 });
        await viewport(page).locator("svg").evaluate((el) => ((el as SVGSVGElement & { kept?: boolean }).kept = true));
        const start = await state(page);
        expect(start.height).toBeLessThanOrEqual(start.screen * 0.75 + 1);
        expect(start.scrolls).toEqual({ x: true, y: true });
        expect(start.firstSeen).toBe(true);
        expect(start.firstAt.x <= 40 || start.atEnd.x).toBe(true);
        expect(start.firstAt.y <= 40 || start.atEnd.y).toBe(true);
        await noDarkFrame(page);
        await shot(page, `${label}-${nodes}-1-start`);

        await page.getByTestId("smart-viewer-mermaid-fit").click();
        await page.getByTestId("smart-viewer-mermaid-fit").click();
        const again = await state(page);
        expect([again.left, again.top, again.firstSeen]).toEqual([start.left, start.top, true]);
        await shot(page, `${label}-${nodes}-1b-fit-off`);

        await page.getByTestId("smart-viewer-mermaid-zoom-out").click();
        await page.getByTestId("smart-viewer-mermaid-zoom-out").click();
        const small = await state(page);
        expect(small.svgWidth).toBeCloseTo(start.svgWidth / 1.5625, 0);

        await viewport(page).focus();
        await page.keyboard.press("+");
        expect((await state(page)).svgWidth).toBeCloseTo(start.svgWidth / 1.25, 0);

        const before = await state(page);
        const box = (await viewport(page).boundingBox())!;
        await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2, { steps: 8 });
        await page.mouse.up();
        const moved = await state(page);
        expect(moved.left).toBeGreaterThan(before.left);
        expect(moved.same).toBe(true);
        await shot(page, `${label}-${nodes}-2-zoomed-moved`);

        const zoom = await frames(page, "zoom");
        const pan = await frames(page, "pan");
        console.log(`[frames] ${label} ${nodes} nodes: zoom median ${zoom.median} ms worst ${zoom.worst} ms, pan median ${pan.median} ms worst ${pan.worst} ms`);
        expect((await state(page)).same).toBe(true);

        await page.getByTestId("smart-viewer-mermaid-reset").click();
        const reset = await state(page);
        expect([reset.svgWidth, reset.left, reset.top]).toEqual([start.svgWidth, start.left, start.top]);

        await page.getByTestId("smart-viewer-mermaid-fit").click();
        await expect.poll(async () => (await state(page)).svgWidth).toBeLessThanOrEqual(start.width + 1);
        await page.getByTestId("smart-viewer-mermaid-zoom-in").click();
        expect((await state(page)).svgWidth).toBeGreaterThan(start.width);
        await page.getByTestId("smart-viewer-mermaid-reset").click();

        await page.getByTestId("smart-viewer-mermaid-wide").click();
        const wide = await state(page);
        expect(wide.width).toBeGreaterThan(wide.screenWidth - 24);
        expect(wide.same).toBe(true);
        await shot(page, `${label}-${nodes}-3-full-width`);
        await page.keyboard.press("Escape");
        await expect.poll(async () => (await state(page)).width).toBeLessThanOrEqual(start.width + 1);
      });
    }

    for (const [name, file] of [["pie", "pie.md"], ["mindmap", "mind.md"]]) {
      test(`${name}: zoom starts from the size on screen`, async ({ page }) => {
        await open(page, file);
        const svg = viewport(page).locator("svg");
        await expect(svg).toBeVisible({ timeout: 30_000 });
        const width = () => svg.evaluate((el) => el.getBoundingClientRect().width);
        const before = await width();
        await page.getByTestId("smart-viewer-mermaid-zoom-in").click();
        expect(await width()).toBeCloseTo(before * 1.25, 0);
        await shot(page, `${label}-${name}-zoomed`);
        await page.getByTestId("smart-viewer-mermaid-zoom-out").click();
        expect(await width()).toBeCloseTo(before, 0);
      });
    }

    test("in the chat: the box stays inside the message, and a plain wheel scrolls it without zooming", async ({ page, request }) => {
      test.setTimeout(120_000);
      await withChatTask(request, "Diagram chat", true, async (taskId) => {
        await page.goto(`${serverBase()}/tasks/${taskId}`);
        if (label === "phone") await page.getByRole("radio", { name: "Chat" }).click();
        await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
        await say(page, `lineage\n\n${fence(lineage(100))}`);
        await expect(viewport(page).locator("svg")).toBeVisible({ timeout: 60_000 });
        await idle(page);
        const start = await state(page);
        expect(start.width).toBeLessThanOrEqual(start.screenWidth);
        expect(start.height).toBeLessThanOrEqual(start.screen * 0.75 + 1);
        expect(start.scrolls).toEqual({ x: true, y: true });
        expect(start.firstSeen).toBe(true);
        await viewport(page).scrollIntoViewIfNeeded();
        await viewport(page).hover();
        await page.mouse.wheel(0, 200);
        await expect.poll(async () => (await state(page)).top).toBeGreaterThan(start.top);
        expect((await state(page)).svgWidth).toBe(start.svgWidth);
        await noDarkFrame(page);
        await shot(page, `${label}-chat`);

        // Near the end of the transcript, full width and back leaves the reader where he was.
        await say(page, "one more line");
        await idle(page);
        const place = () => viewport(page).evaluate((el) => Math.round(el.getBoundingClientRect().top));
        await page.getByTestId("smart-viewer-mermaid-wide").scrollIntoViewIfNeeded();
        await page.waitForTimeout(500);
        const was = await place();
        await page.getByTestId("smart-viewer-mermaid-wide").click();
        await page.waitForTimeout(500);
        if (label === "desktop") {
          // The tooltip must lie in the top layer with the diagram, or the diagram covers it.
          await page.getByTestId("smart-viewer-mermaid-zoom-in").hover();
          const tip = page.getByTestId("icon-tooltip");
          await expect(tip).toHaveText("Zoom in");
          expect(await tip.evaluate((el) => el.closest("[popover]") !== null && el.getBoundingClientRect().width > 0)).toBe(true);
        }
        await shot(page, `${label}-full-width-tooltip`);
        await page.getByTestId("smart-viewer-mermaid-wide").click();
        await page.waitForTimeout(500);
        expect(Math.abs((await place()) - was)).toBeLessThanOrEqual(2);
      });
    });

    test("in the pop-out dialog, Escape leaves the full width and keeps the dialog", { tag: label === "desktop" ? ["@smoke"] : [] }, async ({ page }) => {
      await open(page, "l30.md");
      await page.getByRole("button", { name: "Pop out" }).click();
      const dialog = page.getByTestId("smart-viewer-modal");
      await expect(dialog.locator('[data-testid="smart-viewer-mermaid-svg"] svg')).toBeVisible({ timeout: 60_000 });
      await dialog.getByTestId("smart-viewer-mermaid-wide").click();
      const width = () => dialog.getByTestId("smart-viewer-mermaid-viewport").evaluate((el) => el.getBoundingClientRect().width);
      expect(await width()).toBeGreaterThan(size.width - 24);
      await noDarkFrame(page, dialog.getByTestId("smart-viewer-mermaid"));
      await dialog.getByTestId("smart-viewer-mermaid-zoom-in").click(); // the controls answer on top of the dialog
      await page.keyboard.press("Escape");
      await expect(dialog).toBeVisible();
      await expect.poll(width).toBeLessThan(size.width - 24);
    });

    test("a diagram has no dark frame; a code block beside it stays as it was", { tag: label === "desktop" ? ["@smoke"] : [] }, async ({ page }) => {
      await open(page, "code.md");
      await expect(viewport(page).locator("svg")).toBeVisible({ timeout: 30_000 });
      await noDarkFrame(page);
      await expect(page.locator(".markdown-body pre").first()).toHaveCSS("background-color", CODE_BLOCK);
      await expect(page.locator(".markdown-body pre:has(.smart-viewer-mermaid)")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await shot(page, `${label}-document-with-code`);
    });

    test("drawn in mermaid's neutral theme; a diagram with its own theme keeps it", async ({ page }) => {
      const fill = (selector: string) => viewport(page).locator(selector).first().evaluate((el) => getComputedStyle(el).fill);
      for (const file of ["seq", "git", "forest", "l30"]) {
        await open(page, `${file}.md`);
        await expect(viewport(page).locator("svg")).toBeVisible({ timeout: 30_000 });
        await shot(page, `${label}-theme-${file}`);
        if (file === "forest") expect(await fill(".cluster rect")).toBe("rgb(205, 255, 178)");
        // neutral: a grey subgraph, not the default theme's yellow
        if (file === "l30") expect(await fill(".cluster rect")).not.toBe("rgb(255, 255, 222)");
      }
    });

    test("over the connection limit: the reason and the source", { tag: label === "desktop" ? ["@smoke"] : [] }, async ({ page }) => {
      await open(page, "over.md");
      await expect(page.getByTestId("smart-viewer-mermaid-error")).toContainText("more than 500 connections", { timeout: 30_000 });
      await expect(page.getByTestId("smart-viewer-mermaid-source")).toContainText("A519 --> A520");
      await noDarkFrame(page);
      await noDarkFrame(page, page.getByTestId("smart-viewer-mermaid-source"));
      await shot(page, `${label}-over-limit`);
    });
  });
}

test.describe("large diagrams, a .mmd file and touch", { tag: ["@FR-01.02"] }, () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("two fingers zoom, one finger scrolls", async ({ page }) => {
    await open(page, "l100.mmd");
    await expect(viewport(page).locator("svg")).toBeVisible({ timeout: 60_000 });
    // Opened alone it takes the whole pane, not three quarters of the screen.
    expect((await state(page)).height).toBeGreaterThan(844 * 0.75);
    const start = await state(page);
    expect(start.firstSeen).toBe(true);
    const cdp = await page.context().newCDPSession(page);
    const box = (await viewport(page).boundingBox())!;
    const at = (x: number, y: number) => ({ x: box.x + x, y: box.y + y });
    const touch = (type: string, touchPoints: { x: number; y: number }[]) => cdp.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints });
    await touch("touchStart", [at(100, 200), at(200, 200)]);
    for (let i = 1; i <= 6; i++) await touch("touchMove", [at(100 + i * 6, 200), at(200 - i * 6, 200)]);
    await touch("touchEnd", []);
    const pinched = await state(page);
    expect(pinched.svgWidth).toBeLessThan(start.svgWidth * 0.6);
    await touch("touchStart", [at(250, 200)]);
    for (let i = 1; i <= 8; i++) await touch("touchMove", [at(250 - i * 20, 200)]);
    await touch("touchEnd", []);
    await expect.poll(async () => (await state(page)).left).toBeGreaterThan(pinched.left);
    await shot(page, "phone-mmd-pinched");
  });
});
