import { expect, test } from "@playwright/test";
import path from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const leadsRoot = guardedLeadsRoot();
const absent = { status: 404, json: { error: "leadwright_absent" } };

for (const [width, height] of [[390, 844], [820, 1180], [1180, 820], [1440, 900]]) {
  const touch = width < 1200;
  test.describe(`Org bootstrap at ${width}px`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch });
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.route("**/api/org/assistants/daemon", (route) => route.fulfill({ json: { status: "running" } }));
    });
    test.afterEach(() => removeLeadsPath(leadsRoot));

    test("recovers an existing organization when the first chart response disagrees with the delayed roster", async ({ page }) => { // @covers FR-01.71
      removeLeadsPath(leadsRoot);
      mkdirSync(leadsRoot, { recursive: true });
      writeFileSync(path.join(leadsRoot, LEADWRIGHT_STATE_FILE), leadwrightStateJson({ reporter: { name: "Release reporter" } }));
      let releaseRoster!: () => void;
      const waitForRoster = new Promise<void>((resolve) => { releaseRoster = resolve; });
      await page.route("**/api/org/leads", async (route) => { await waitForRoster; await route.continue(); });
      let chartReads = 0;
      await page.route("**/api/org/org-chart", (route) => ++chartReads === 1 ? route.fulfill(absent) : route.continue());
      let bootstrapChecks = 0;
      await page.route(/\/api\/org\/assistants\/(onboarding|create-availability)$/, (route) => {
        bootstrapChecks++;
        return route.fulfill({ json: { setup: "ready", availability: "present", findings: [], projects: [] } });
      });
      try {
        await page.goto("/org");
        await expect(page.getByTestId("org-page")).toBeVisible();
        await expect.poll(() => chartReads).toBeGreaterThanOrEqual(1);
        await expect(page.getByRole("status").filter({ hasText: "Loading" })).toBeVisible();
        await expect(page.getByRole("heading", { name: "Create your first assistant" })).toHaveCount(0);
        releaseRoster();
        await expect(page.getByTestId("org-chart")).toBeVisible();
        await expect(page.getByTestId("lead-card")).toContainText("Release reporter");
        await expect(page.getByTestId("org-page-broken")).toHaveCount(0);
        expect(chartReads).toBe(2);
        expect(bootstrapChecks).toBe(0);
        await expect(page.getByTestId("org-daemon-card")).toContainText("Leadwright is running.");
        if (process.env.ORG_BOOTSTRAP_QA_DIR) await page.screenshot({ path: path.join(process.env.ORG_BOOTSTRAP_QA_DIR, `${width}-recovered.png`) });
      } finally {
        releaseRoster();
      }
    });

    test("shows persistent errors with retry and reserves the first-assistant entry for confirmed absence", async ({ page }) => { // @covers FR-01.71
      removeLeadsPath(leadsRoot);
      let available = false;
      await page.route("**/api/org/org-chart", (route) => route.fulfill(absent));
      await page.route("**/api/org/leads", (route) => route.fulfill(available ? absent : { status: 503, json: { error: "unavailable" } }));
      await page.route("**/api/org/assistants/onboarding", (route) => route.fulfill({ json: { setup: "ready", findings: [], projects: [] } }));
      await page.route("**/api/org/assistants/create-availability", (route) => route.fulfill({ json: { availability: "cli_ready", reason: null } }));
      await page.route("**/api/org/assistants/claude-trust*", (route) => route.fulfill({ json: { state: "root_trusted" } }));
      await page.goto("/org");
      const error = page.getByTestId("org-roster-error");
      await expect(error.getByRole("alert")).toContainText("Couldn't load your assistants");
      await expect(page.getByRole("heading", { name: "Create your first assistant" })).toHaveCount(0);
      const retry = error.getByRole("button", { name: "Try again" });
      await expect(retry).toHaveCSS("color", "rgb(28, 25, 23)");
      if (touch) expect((await retry.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      else { await retry.focus(); await expect(retry).toBeFocused(); }
      if (process.env.ORG_BOOTSTRAP_QA_DIR) await page.screenshot({ path: path.join(process.env.ORG_BOOTSTRAP_QA_DIR, `${width}-error.png`) });
      available = true;
      if (touch) await retry.tap();
      else await page.keyboard.press("Enter");
      await expect(page.getByRole("heading", { name: "Create your first assistant" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Create assistant" })).toBeVisible();
      if (process.env.ORG_BOOTSTRAP_QA_DIR) await page.screenshot({ path: path.join(process.env.ORG_BOOTSTRAP_QA_DIR, `${width}-empty.png`) });
    });
  });
}

test("keeps the existing Org on a stale tab and recovers after the isolated server restarts", async ({ page, context }) => { // @covers FR-01.71
  removeLeadsPath(leadsRoot);
  mkdirSync(leadsRoot, { recursive: true });
  writeFileSync(path.join(leadsRoot, LEADWRIGHT_STATE_FILE), leadwrightStateJson({ reporter: { name: "Release reporter" } }));
  let restarting = false;
  await page.route("**/api/org/org-chart", (route) => restarting
    ? route.fulfill({ status: 503, json: { error: "server_restarting" } })
    : route.continue());
  await page.route("**/api/org/leads", (route) => restarting
    ? route.fulfill({ status: 503, json: { error: "server_restarting" } })
    : route.continue());
  await page.clock.setSystemTime(new Date());
  try {
    await page.goto("/org");
    await expect(page.getByTestId("lead-card")).toContainText("Release reporter");
    restarting = true;
    await page.clock.setSystemTime(Date.now() + 120_000);
    await page.evaluate(() => { window.dispatchEvent(new Event("visibilitychange")); });
    await expect(page.getByTestId("org-page-broken")).toContainText("server_restarting");
    await expect(page.getByTestId("org-chart")).toBeVisible();
    await expect(page.getByTestId("lead-card")).toContainText("Release reporter");
    await expect(page.getByRole("heading", { name: "Create your first assistant" })).toHaveCount(0);

    await context.setOffline(true);
    const restart = await page.request.post("/__e2e/restart-server");
    expect(restart.ok()).toBe(true);
    restarting = false;
    await context.setOffline(false);
    await expect(page.getByTestId("org-page-broken")).toHaveCount(0);
    await expect(page.getByTestId("org-roster-error")).toHaveCount(0);
    await expect(page.getByTestId("lead-card")).toContainText("Release reporter");
    await expect(page.getByRole("heading", { name: "Create your first assistant" })).toHaveCount(0);
  } finally {
    await context.setOffline(false);
    removeLeadsPath(leadsRoot);
  }
});

test("rechecks a missing roster against a real chart without offering first setup", async ({ page }) => { // @covers FR-01.71
  removeLeadsPath(leadsRoot);
  mkdirSync(leadsRoot, { recursive: true });
  writeFileSync(path.join(leadsRoot, LEADWRIGHT_STATE_FILE), leadwrightStateJson({ reporter: { name: "Release reporter" } }));
  let reads = 0;
  await page.route("**/api/org/leads", (route) => ++reads === 1 ? route.fulfill(absent) : route.continue());
  try {
    await page.goto("/org");
    await expect(page.getByTestId("org-chart")).toBeVisible();
    await expect(page.getByTestId("lead-card")).toContainText("Release reporter");
    expect(reads).toBe(2);
    await expect(page.getByTestId("org-page-broken")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Create your first assistant" })).toHaveCount(0);
  } finally {
    removeLeadsPath(leadsRoot);
  }
});

test("does not reuse cached absence when returning to Org after an assistant was created elsewhere", async ({ page }) => { // @covers FR-01.71
  removeLeadsPath(leadsRoot);
  await page.route("**/api/org/assistants/setup-presence", (route) => route.fulfill({ json: { ready: true } }));
  await page.route("**/api/org/assistants/onboarding", (route) => route.fulfill({ json: { setup: "ready", findings: [], projects: [] } }));
  await page.route("**/api/org/assistants/create-availability", (route) => route.fulfill({ json: { availability: "cli_ready", reason: null } }));
  let checkReads = false;
  let pendingReads = 0;
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/api\/org\/(org-chart|leads)$/, async (route) => {
    if (checkReads) { pendingReads++; await delayed; }
    await route.continue();
  });
  try {
    await page.goto("/org");
    const welcome = page.getByRole("heading", { name: "Create your first assistant" });
    await expect(welcome).toBeVisible();
    await page.getByTestId("sidebar-inline").getByRole("link", { name: "Projects", exact: true }).click();
    await expect(page.getByTestId("org-page")).toHaveCount(0);
    mkdirSync(leadsRoot, { recursive: true });
    writeFileSync(path.join(leadsRoot, LEADWRIGHT_STATE_FILE), leadwrightStateJson({ reporter: { name: "Release reporter" } }));
    checkReads = true;
    await page.getByTestId("sidebar-inline").getByRole("link", { name: "Org", exact: true }).click();
    await expect.poll(() => pendingReads).toBeGreaterThanOrEqual(2);
    await expect(welcome).toHaveCount(0);
    release();
    await expect(page.getByTestId("lead-card")).toContainText("Release reporter");
    await expect(welcome).toHaveCount(0);
  } finally {
    release();
    removeLeadsPath(leadsRoot);
  }
});
