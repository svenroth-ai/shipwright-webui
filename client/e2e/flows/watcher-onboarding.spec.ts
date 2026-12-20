import { expect, test } from "@playwright/test";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";

const root = guardedLeadsRoot();
const shots = process.env.SW_SHOT_DIR;
const project = "C:/Synthetic/Studio";
const sessionId = "12345678-1234-4123-8123-123456789abc";
const at = "2026-12-20T08:00:00Z";

test.afterEach(() => removeLeadsPath(root));

for (const { width, height } of [{ width: 390, height: 844 }, { width: 820, height: 1180 }, { width: 1180, height: 820 }, { width: 1440, height: 900 }]) {
  test(`first watcher after setup at ${width}px`, async ({ browser }) => { // @covers FR-01.71
    const touch = width < 1440;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    try {
      const page = await context.newPage();
      const shot = async (name: string) => {
        if (shots) await page.screenshot({ path: path.join(shots, String(width), name + ".png"), animations: "disabled" });
      };
      let ready = false;
      let created = 0;
      await page.route("**/api/org/assistants/setup-presence", (route) => route.fulfill({ json: { ready } }));
      await page.route("**/api/org/assistants/onboarding", (route) => {
        if (route.request().method() === "POST") ready = true;
        return route.fulfill({ json: { setup: ready ? "ready" : "missing", findings: [], canSetup: true, projects: [],
          ...(ready ? { watcherReady: true } : {}) } });
      });
      await page.route("**/api/org/assistants/create-availability", (route) => route.fulfill({ json: { availability: "cli_ready", reason: null } }));
      await page.route("**/api/projects", (route) => route.fulfill({ json: { data: [
        { id: "studio-fixture", name: "Studio project", path: project },
      ] } }));
      await page.route("**/api/org/assistants/read-folder-check", (route) => route.fulfill({ json: { access: "protected" } }));
      await page.route("**/api/org/assistants/watcher-sources", (route) => {
        const granted = route.request().postDataJSON().protectedReadRoots.includes(project);
        return route.fulfill({ json: {
          projects: granted ? [project] : [], protectedProjects: granted ? [project] : [], incomplete: false,
          claude: granted ? [{ sessionId, project, at }] : [], codex: [],
        } });
      });
      await page.route("**/api/org/assistants/daemon", (route) => route.fulfill({ json: { status: created ? "running" : "stopped" } }));
      await page.route("**/api/org/assistants", async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        expect(route.request().postDataJSON()).toMatchObject({ id: "release-watcher", watcher: true, startDaemon: true,
          record: { stage: "watches", name: "Release watcher", watcherFocus: "How I review releases",
            readRoots: [project], protectedReadRoots: [project], writeRoots: [],
            observationSources: { claude: { mode: "sessions", sessions: [{ sessionId, project }] }, codex: { mode: "projects", projects: [project] } } } });
        created++;
        return route.fulfill({ json: { id: "release-watcher", name: "Release watcher", stage: "watches", daemon: { status: "running" } } });
      });
      const compact = width === 390;
      await page.goto(compact ? "/more" : "/projects");
      const org = compact ? page.getByTestId("nav-row-org") : page.getByRole("link", { name: "Org", exact: true });
      await expect(org).toHaveCount(0);
      await page.goto("/org");
      await page.getByRole("radio", { name: /Local only/ }).check();
      await page.getByRole("button", { name: "Set up Leadwright", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Welcome to Org" })).toBeVisible();
      await shot("empty-org");
      await page.goto(compact ? "/more" : "/projects");
      await expect(org).toBeVisible();
      await page.reload();
      await expect(org).toBeVisible();
      if (compact) await page.getByRole("button", { name: "Search and commands" }).tap();
      else await page.keyboard.press("Control+k");
      await expect(page.getByTestId("command-item-open:org")).toBeVisible();
      await page.keyboard.press("Escape");
      await org.click();
      await page.getByTestId("org-first-assistant-link").click();
      await expect(page.getByText("How would you like to start?")).toBeVisible();
      await shot("start");
      const watcher = page.getByRole("button", { name: /Create a watcher/ });
      if (touch) await watcher.tap();
      else {
        await watcher.focus();
        await page.keyboard.press("Enter");
      }
      const sources = page.getByTestId("watcher-sources");
      if (width === 390 || width === 1180) {
        await sources.getByLabel("Choose a registered project").selectOption(project);
      } else {
        await sources.getByLabel("Add a folder by its full path").fill(project);
        await sources.getByRole("button", { name: "Add folder" }).click();
      }
      const claude = sources.getByRole("group", { name: "Claude Code" });
      const codex = sources.getByRole("group", { name: "Codex" });
      await claude.getByRole("combobox").selectOption("sessions");
      await expect(claude.getByText("No sessions are available.")).toBeVisible();
      const grant = sources.getByRole("checkbox", { name: /Allow.*protected/i });
      await grant.check();
      await claude.getByRole("checkbox", { name: new RegExp(sessionId) }).check();
      await codex.getByRole("combobox").selectOption("projects");
      await codex.getByRole("checkbox", { name: /Studio/ }).check();
      await sources.getByLabel("Learning focus (optional)").fill("How I review releases");
      await shot("sources");
      await sources.getByRole("heading").scrollIntoViewIfNeeded();
      await shot("sources-top");
      await sources.getByTestId("assistant-wizard-next").click();
      const place = page.getByTestId("assistant-wizard-step-place");
      await place.getByLabel("Name", { exact: true }).fill("Release watcher");
      await place.getByTestId("assistant-wizard-back").click();
      await expect(sources.getByLabel("Learning focus (optional)")).toHaveValue("How I review releases");
      await sources.getByTestId("assistant-wizard-next").click();
      const start = place.getByRole("checkbox", { name: "Start Leadwright after saving" });
      await expect(start).not.toBeChecked();
      await start.check();
      const finish = place.getByRole("button", { name: "Create watcher" });
      if (compact) {
        await finish.evaluate((button) => button.scrollIntoView({ block: "end" }));
        const buttonBox = await finish.boundingBox();
        const tabs = await page.getByTestId("tab-bar").boundingBox();
        expect(buttonBox).not.toBeNull();
        expect(tabs).not.toBeNull();
        expect(buttonBox!.y + buttonBox!.height).toBeLessThan(tabs!.y);
      }
      await shot("finish");
      if (touch) await finish.tap();
      else await finish.click();
      await expect(page.getByRole("heading", { name: "Release watcher is ready to watch" })).toBeVisible();
      await expect(page.getByText("Leadwright will pick it up automatically.", { exact: false })).toBeVisible();
      expect(created).toBe(1);
      await shot("created");
    } finally {
      await context.close();
    }
  });
}
