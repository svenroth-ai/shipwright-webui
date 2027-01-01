/*
 * serve.test.ts — GET /api/external/projects/:id/designs/:rest{.+} (AC1 host).
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";

import { injectFeedbackBridge, DESIGN_SANDBOX_CSP } from "../serve.js";
import { makeApp, PROJECT_ID } from "./_helpers.js";

let dir: string;
let designsDir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "designrev-serve-"));
  designsDir = path.join(dir, ".shipwright", "designs");
  mkdirSync(designsDir, { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("GET /designs/* (viewer host)", () => {
  it("serves index.html as text/html with the feedback bridge injected before the viewer script", async () => {
    writeFileSync(
      path.join(designsDir, "index.html"),
      "<html><body><h1>Viewer</h1><script>const x=1;</script></body></html>",
    );
    const app = makeApp(dir);
    const res = await app.request(`/api/external/projects/${PROJECT_ID}/designs/index.html`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("shipwright:design-feedback");
    expect(html).toContain("window.showSaveFilePicker");
    expect(html.indexOf("showSaveFilePicker")).toBeLessThan(html.indexOf("const x=1"));
  });

  it("serves a nested screen file verbatim (no bridge) as text/html", async () => {
    mkdirSync(path.join(designsDir, "screens"), { recursive: true });
    writeFileSync(
      path.join(designsDir, "screens", "01-dashboard.html"),
      "<html><body>Dashboard mockup</body></html>",
    );
    const app = makeApp(dir);
    const res = await app.request(
      `/api/external/projects/${PROJECT_ID}/designs/screens/01-dashboard.html`,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("Dashboard mockup");
    expect(html).not.toContain("shipwright:design-feedback");
  });

  // @covers FR-01.71
  it("sets nosniff but NOT default-src 'none' (that would blank the viewer); every served type has an explicit MIME", async () => {
    writeFileSync(path.join(designsDir, "index.html"), "<html></html>");
    const app = makeApp(dir);
    const res = await app.request(`/api/external/projects/${PROJECT_ID}/designs/index.html`);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toBe(`${DESIGN_SANDBOX_CSP}; frame-ancestors 'self'`);
    expect(res.headers.get("x-dns-prefetch-control")).toBe("off");
  });

  // assistant-sessions WU 14D 3f-bis: the sandbox CSP is on EVERY response, error answers included.
  for (const [label, rel, setup] of [
    ["404 missing asset", "nope.html", () => undefined],
    ["400 traversal", encodeURIComponent("../../src/secret.ts"), () => undefined],
    ["400 not a file", "screens", () => mkdirSync(path.join(designsDir, "screens"), { recursive: true })],
    ["415 unsupported extension", "notes.exe", () => writeFileSync(path.join(designsDir, "notes.exe"), "binary")],
  ] as const) {
    // @covers FR-01.71
    it(`${label}: the error answer carries the sandbox CSP and nosniff too`, async () => {
      setup();
      const res = await makeApp(dir).request(`/api/external/projects/${PROJECT_ID}/designs/${rel}`);
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.headers.get("content-security-policy")).toBe(DESIGN_SANDBOX_CSP);
      expect(res.headers.get("x-dns-prefetch-control")).toBe("off");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    });
  }

  // @covers FR-01.71
  it("404 for an unknown project carries the sandbox CSP too", async () => {
    const res = await makeApp(dir).request(`/api/external/projects/no-such-project/designs/index.html`);
    expect(res.status).toBe(404);
    expect(res.headers.get("content-security-policy")).toBe(DESIGN_SANDBOX_CSP);
    expect(res.headers.get("x-dns-prefetch-control")).toBe("off");
  });

  // @covers FR-01.71
  it("a nested index.html is a screen: no bridge and no frame-ancestors (only the root viewer gets them)", async () => {
    mkdirSync(path.join(designsDir, "screens"), { recursive: true });
    writeFileSync(path.join(designsDir, "screens", "index.html"), "<html><body><script>1</script></body></html>");
    const res = await makeApp(dir).request(`/api/external/projects/${PROJECT_ID}/designs/screens/index.html`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toBe(DESIGN_SANDBOX_CSP);
    expect(res.headers.get("x-dns-prefetch-control")).toBe("off");
    expect(await res.text()).not.toContain("shipwright:design-feedback");
  });

  // assistant-sessions WU 14D: a design artifact never runs on the WebUI's own origin, however it is opened.
  for (const [rel, body] of [
    ["index.html", "<html></html>"],
    ["screens/01.html", "<html></html>"],
    ["art/logo.svg", "<svg xmlns='http://www.w3.org/2000/svg'><script>fetch('/api/org/items/x/approve',{method:'POST'})</script></svg>"],
    ["app.js", "console.log(1)"],
  ] as const) {
    // @covers FR-01.71
    it(`${rel} is served with a sandbox CSP that never allows the same origin`, async () => {
      mkdirSync(path.dirname(path.join(designsDir, rel)), { recursive: true });
      writeFileSync(path.join(designsDir, rel), body);
      const res = await makeApp(dir).request(`/api/external/projects/${PROJECT_ID}/designs/${rel}`);
      expect(res.status).toBe(200);
      const csp = res.headers.get("content-security-policy") ?? "";
      expect(csp).toMatch(/^sandbox allow-scripts allow-modals(;|$)/);
      expect(csp).not.toContain("allow-same-origin");
      // Only the viewer (framed by the WebUI itself) pins its ancestors; screens are framed by the opaque viewer.
      expect(csp.includes("frame-ancestors 'self'")).toBe(rel === "index.html");
    });
  }

  // @covers FR-01.71
  it("the bridge posts to its parent with target * (an opaque origin cannot name it) and stands in for refused localStorage and sessionStorage", async () => {
    writeFileSync(path.join(designsDir, "index.html"), "<html><body><p>viewer</p></body></html>");
    const html = await (await makeApp(dir).request(`/api/external/projects/${PROJECT_ID}/designs/index.html`)).text();
    expect(html).not.toContain("window.location.origin");
    // Run the injected bridge the way an opaque-origin document would: both storages throw SecurityError.
    const bridge = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";
    expect(bridge).toContain("shipwright:design-feedback");
    const posted: Array<{ data: unknown; target: unknown }> = [];
    const win: Record<string, unknown> = { parent: { postMessage: (data: unknown, target: unknown) => posted.push({ data, target }) } };
    for (const name of ["localStorage", "sessionStorage"]) {
      Object.defineProperty(win, name, {
        configurable: true,
        get: () => {
          throw new Error("SecurityError");
        },
      });
    }
    vm.runInNewContext(bridge, { window: win, Promise, Object, String });
    for (const name of ["localStorage", "sessionStorage"]) {
      const store = win[name] as Storage;
      store.setItem("draft", "1");
      expect(store.getItem("draft")).toBe("1");
      expect(store.length).toBe(1);
    }
    type Writable = { write: (t: string) => Promise<void>; close: () => Promise<void> };
    const picker = win.showSaveFilePicker as () => Promise<{ createWritable: () => Promise<Writable> }>;
    const writable = await (await picker()).createWritable();
    await writable.write("# feedback");
    await writable.close();
    expect(posted).toEqual([{ data: { type: "shipwright:design-feedback", markdown: "# feedback" }, target: "*" }]);
  });

  it("404 for a missing asset", async () => {
    const app = makeApp(dir);
    const res = await app.request(`/api/external/projects/${PROJECT_ID}/designs/nope.html`);
    expect(res.status).toBe(404);
  });

  it("rejects traversal outside the designs subtree (R5)", async () => {
    mkdirSync(path.join(dir, "src"), { recursive: true });
    writeFileSync(path.join(dir, "src", "secret.ts"), "TOP SECRET");
    const app = makeApp(dir);
    const res = await app.request(
      `/api/external/projects/${PROJECT_ID}/designs/${encodeURIComponent("../../src/secret.ts")}`,
    );
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain("TOP SECRET");
  });

  it("415 for an unsupported asset extension", async () => {
    writeFileSync(path.join(designsDir, "notes.exe"), "binary");
    const app = makeApp(dir);
    const res = await app.request(`/api/external/projects/${PROJECT_ID}/designs/notes.exe`);
    expect(res.status).toBe(415);
  });
});

describe("injectFeedbackBridge (unit)", () => {
  it("inserts before </body> when there is no <script>", () => {
    const out = injectFeedbackBridge("<html><body>x</body></html>");
    expect(out.indexOf("showSaveFilePicker")).toBeLessThan(out.indexOf("</body>"));
  });
  it("appends when there is neither <script> nor </body>", () => {
    expect(injectFeedbackBridge("<div>x</div>")).toContain("showSaveFilePicker");
  });
});
