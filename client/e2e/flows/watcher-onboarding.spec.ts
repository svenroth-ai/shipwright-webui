import { chooseMenu } from "../helpers/chooseMenu";
import { expect, test } from "@playwright/test";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";

const root = guardedLeadsRoot();
const shots = process.env.SW_SHOT_DIR;
const project = "C:/Synthetic/Studio";
const sessionId = "12345678-1234-4123-8123-123456789abc";
const moved = "12345678-1111-4111-8111-123456789def";
const at = "2026-12-20T08:00:00Z";

test.afterEach(() => removeLeadsPath(root));

for (const { width, height } of [{ width: 390, height: 844 }, { width: 820, height: 1180 }, { width: 1180, height: 820 }, { width: 1440, height: 900 }]) {
  test(`first watcher after setup at ${width}px`, async ({ browser }) => { // @covers FR-01.71
    const touch = width < 1440;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: "reduce" });
    try {
      const page = await context.newPage();
      const shot = async (name: string) => {
        if (shots) await page.screenshot({ path: path.join(shots, String(width), name + ".png"), animations: "disabled" });
      };
      let ready = false;
      let trusted = false;
      const trustFolder = "C:/Synthetic/Command Center/Assistants";
      await page.route("**/api/org/assistants/claude-trust*", (route) => {
        expect(route.request().method()).toBe("GET");
        const guidance = new URL(route.request().url()).searchParams.get("guidance") === "1";
        return route.fulfill({ json: trusted ? { state: "root_trusted" } : {
          state: "needed", ...(guidance ? { folder: trustFolder } : {}),
        } });
      });
      let created = 0;
      let profileReads = 0;
      await page.route("**/api/org/sharedprofile", (route) => {
        expect(route.request().method()).toBe("GET");
        profileReads++;
        return route.fulfill({ json: { revision: null, before: "", approved: "", after: "" } });
      });
      await page.route("**/api/org/assistants/setup-presence", (route) => route.fulfill({ json: { ready } }));
      await page.route("**/api/org/assistants/onboarding", (route) => {
        if (route.request().method() === "POST") ready = true;
        return route.fulfill({ json: { setup: ready ? "ready" : "missing", findings: [], canSetup: true, projects: [],
          ...(ready ? { watcherReady: true, historyReady: true } : {}) } });
      });
      await page.route("**/api/org/assistants/create-availability", (route) => route.fulfill({ json: { availability: "cli_ready", reason: null } }));
      await page.route("**/api/projects", (route) => route.fulfill({ json: { data: [
        { id: "studio-fixture", name: "Studio project", path: project },
      ] } }));
      await page.route("**/api/org/assistants/read-folder-check", (route) => route.fulfill({ json: { access: "protected" } }));
      await page.route("**/api/org/assistants/observation-history-source", (route) => {
        expect(route.request().postDataJSON()).toMatchObject({ client: "claude", session: moved, project, protectedReadRoots: [project] });
        return route.fulfill({ json: { status: "available", project, firstAt: at, lastAt: at, incomplete: false } });
      });
      let catalogReads = 0;
      await page.route("**/api/org/assistants/watcher-sources", (route) => {
        catalogReads++;
        const input = route.request().postDataJSON();
        const granted = input.protectedReadRoots.includes(project);
        if (input.session) {
          expect(input.session).toBe(moved);
          return route.fulfill({ json: { projects: [project], protectedProjects: [project], incomplete: false, claude: [], codex: [] } });
        }
        if (input.sourcePage) {
          expect(input.sourcePage).toBe("128." + "a".repeat(64));
          return route.fulfill({ json: { projects: [project], protectedProjects: [project], incomplete: false,
            claude: [{ sessionId: "abcdef22-1234-4123-8123-123456789abc", project, at, title: "Older planning session" }], codex: [] } });
        }
        return route.fulfill({ json: {
          projects: granted ? [project] : [], protectedProjects: granted ? [project] : [], incomplete: false, ...(granted ? { nextPage: "128." + "a".repeat(64) } : {}),
          claude: granted ? [{ sessionId, project, at, title: "Release checklist" },
            { sessionId: "77777777-aaaa-bbbb-cccc-123456780001", project, at: "2026-12-21T08:20:00Z" },
            ...Array.from({ length: 25 }, (_, index) => ({ sessionId: `99999999-aaaa-bbbb-cccc-${String(index).padStart(12, "0")}`,
              project, at: "2026-12-19T08:00:00Z", title: `Synthetic planning session ${index + 1}` }))] : [],
          codex: granted ? [{ threadId: "abcdef11-1234-4123-8123-123456789abc", project,
            rollout: "sessions/2026/12/20/rollout-synthetic.jsonl", at: "2026-12-20T08-40-00", title: "Development review" },
            { threadId: "77777777-aaaa-bbbb-cccc-123456780002", project, rollout: "sessions/non-titled.jsonl", at: "2026-12-21T08-25-00" },
            ...Array.from({ length: 25 }, (_, index) => ({ threadId: `88888888-aaaa-bbbb-cccc-${String(index).padStart(12, "0")}`,
              project, rollout: `sessions/fixture-${index}.jsonl`, at: "2026-12-18T08-00-00", title: `Synthetic Codex session ${index + 1}` }))] : [],
        } });
      });
      await page.route("**/api/org/assistants/daemon", (route) => route.fulfill({ json: { status: created ? "running" : "stopped" } }));
      let finishCreate!: () => void;
      const hold = new Promise<void>(resolve => { finishCreate = resolve; });
      await page.route("**/api/org/assistants", async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        expect(route.request().postDataJSON()).toMatchObject({ id: "release-watcher", watcher: true, startDaemon: true,
          record: { stage: "watches", name: "Release watcher", watcherFocus: "How I review releases",
            readRoots: [project], protectedReadRoots: [project], writeRoots: [],
            observationSources: { claude: { mode: "sessions", sessions: [
              { sessionId, project, history: { start: { kind: "now" } } },
              { sessionId: moved, project, history: { start: { kind: "all" }, alias: "Studio handover" } },
            ] }, codex: { mode: "projects", projects: [project] } } } });
        created++;
        await hold;
        return route.fulfill({ json: { id: "release-watcher", name: "Release watcher", stage: "watches", daemon: { status: "running" } } });
      });
      const compact = width === 390;
      await page.goto(compact ? "/more" : "/projects");
      const org = compact ? page.getByTestId("nav-row-org") : page.getByRole("link", { name: "Org", exact: true });
      await expect(org).toHaveCount(0);
      await page.goto("/org");
      await page.getByRole("radio", { name: /Local only/ }).check();
      const setup = page.getByTestId("org-page-not-installed");
      await expect(setup.locator(".org-card")).toHaveCSS("background-color", "rgb(41, 38, 34)");
      await shot("setup-org");
      const trust = page.getByRole("region", { name: "Claude Code folder trust" });
      await expect(trust).toBeVisible();
      await expect(trust.getByText(trustFolder)).toHaveCount(0);
      const showTrust = trust.getByRole("button", { name: "Show setup instructions" });
      await showTrust.focus();
      await page.keyboard.press("Enter");
      await expect(trust.getByText(trustFolder)).toBeVisible();
      await expect(trust.getByText(/including future ones/)).toBeVisible();
      await trust.scrollIntoViewIfNeeded();
      await shot("claude-trust-instructions");
      trusted = true;
      await trust.getByRole("button", { name: "Check again" }).click();
      await expect(trust.getByText(/trusts this folder/)).toBeVisible();
      await expect(trust.getByText(trustFolder)).toHaveCount(0);
      await page.getByRole("button", { name: "Set up Leadwright", exact: true }).click();
      const welcome = page.getByTestId("org-first-assistant-panel");
      const title = welcome.getByRole("heading", { name: "Create your first assistant" });
      const create = welcome.getByRole("link", { name: "Create assistant" });
      const profile = welcome.getByRole("button", { name: "Set up shared profile" });
      await expect(title).toBeVisible();
      await expect(title).toHaveCSS("font-size", "30px");
      await expect(title).toHaveCSS("font-weight", "600");
      await expect(welcome).toHaveCSS("background-color", "rgb(252, 251, 248)");
      await expect(create).toHaveAttribute("href", "/org/new-lead");
      await expect(profile).toBeInViewport();
      const bounds = await welcome.boundingBox();
      const welcomeHeading = await title.boundingBox();
      expect(bounds?.width).toBeLessThanOrEqual(680);
      expect(bounds?.x).toBeGreaterThanOrEqual(0);
      expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(width);
      if (touch) {
        expect((await create.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        expect((await profile.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      }
      const family = await page.getByTestId("org-header").evaluate((element) => getComputedStyle(element).fontFamily);
      for (const text of [title, welcome.getByText("Start with one task you’d like help with."), create, profile]) {
        await expect(text).toHaveCSS("font-family", family);
      }
      console.log(`Org at ${width}px uses ${family}`);
      await shot("empty-org");
      expect(profileReads).toBe(0);
      if (touch) await profile.tap();
      else {
        await profile.focus();
        await expect(profile).toBeFocused();
        await page.keyboard.press("Enter");
      }
      await expect(page.getByRole("textbox", { name: "Profile text" })).toBeVisible();
      expect(profileReads).toBe(1);
      await page.getByRole("button", { name: "Close editor", exact: true }).click();
      await expect(page.getByTestId("org-principal-editor")).toHaveCount(0);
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
      const nextHeading = page.getByText("How would you like to start?", { exact: true });
      await expect(nextHeading).toBeVisible();
      const nextHeadingBox = await nextHeading.boundingBox();
      expect(Math.abs((nextHeadingBox?.y ?? 0) - (welcomeHeading?.y ?? 0))).toBeLessThanOrEqual(2);
      const stepBounds = await page.getByTestId("assistant-wizard-step-purpose").boundingBox();
      expect(Math.abs((stepBounds?.y ?? 0) - (bounds?.y ?? 0))).toBeLessThanOrEqual(2);
      await expect(page.locator(".assistant-wizard-page .org-ground")).toHaveCSS("background-color", compact ? "rgb(35, 33, 30)" : "rgba(0, 0, 0, 0.1)");
      if (!touch) await page.mouse.move(0, 0);
      await expect(page.getByRole("button", { name: /Create a watcher/ })).toHaveCSS("background-color", "rgb(255, 255, 255)");
      await shot("start");
      const watcher = page.getByRole("button", { name: /Create a watcher/ });
      if (touch) await watcher.tap();
      else {
        await watcher.focus();
        await page.keyboard.press("Enter");
      }
      await expect(page.getByTestId("assistant-wizard-header")).toContainText("New assistant / Watcher");
      const access = page.getByTestId("watcher-access");
      const sources = page.getByTestId("watcher-sources");
      if (width === 390 || width === 1180) {
        await chooseMenu(access.getByLabel("Choose a registered project"), project);
      } else {
        await access.getByLabel("Add a folder by its full path").fill(project);
        await access.getByRole("button", { name: "Add folder" }).click();
      }
      const grant = access.getByRole("checkbox", { name: /Allow.*protected/i });
      await grant.check();
      await shot("access");
      await access.getByTestId("assistant-wizard-next").click();
      await expect(sources.getByRole("list", { name: "Watcher setup progress" }).locator('[aria-current="step"]')).toHaveText("2Sources");
      const nextButton = sources.getByTestId("assistant-wizard-next");
      await expect(sources.getByText("Development review")).toBeVisible();
      await expect(sources.getByRole("checkbox", { name: /Studio project · Claude Code.*Title unavailable.*56780001.*Dec 21/ })).toBeVisible();
      await expect(sources.getByRole("checkbox", { name: /Studio project · Codex.*Title unavailable.*56780002.*Dec 21/ })).toBeVisible();
      await shot("scoped-title-fallbacks");
      await sources.getByRole("checkbox", { name: /Release checklist/ }).check();
      const headerBox = await sources.getByRole("heading").boundingBox();
      const nextBox = await nextButton.boundingBox();
      await sources.getByText("Synthetic planning session 25", { exact: true }).scrollIntoViewIfNeeded();
      expect((await sources.getByRole("heading").boundingBox())?.y).toBe(headerBox?.y);
      expect((await nextButton.boundingBox())?.y).toBe(nextBox?.y);
      const search = sources.getByRole("searchbox");
      await search.fill("Release checklist");
      await expect(sources.getByText("Development review")).toHaveCount(0);
      await expect(sources.getByRole("checkbox", { name: /Release checklist/ })).toBeChecked();
      await search.fill("");
      const beforeRefresh = catalogReads;
      await sources.getByRole("button", { name: "Refresh sessions" }).click();
      await expect.poll(() => catalogReads).toBe(beforeRefresh + 1);
      await expect(sources.getByRole("checkbox", { name: /Release checklist/ })).toBeChecked();
      await expect(sources).toHaveCSS("background-color", "rgb(237, 234, 231)");
      await expect(sources.getByText("Choose the sessions it can learn from.")).toHaveCSS("color", "rgb(68, 64, 60)");
      await expect(sources.getByRole("radio", { name: "Sessions", checked: true })).toHaveCSS("background-color", "rgb(255, 255, 255)");
      await expect(sources.getByRole("radio", { name: "Entire projects", checked: false })).toHaveCSS("color", "rgb(68, 64, 60)");
      await shot("sources");
      if (compact) {
        await page.setViewportSize({ width, height: 480 });
        await search.focus();
        await expect(search).toBeFocused();
        await expect.poll(async () => {
          const button = await nextButton.boundingBox();
          return button ? button.y + button.height : Infinity;
        }).toBeLessThanOrEqual(480);
        await shot("sources-reduced-height");
        await page.setViewportSize({ width, height });
      }
      await sources.getByRole("button", { name: "Load older sessions" }).click();
      await expect(sources.getByText("Older planning session", { exact: true })).toBeVisible();
      await expect(sources.getByRole("checkbox", { name: /Release checklist/ })).toBeChecked();
      await chooseMenu(sources.getByRole("button", { name: "Filter by client" }), "claude");
      await search.fill(moved);
      await sources.getByRole("button", { name: "Find session by ID" }).click();
      const olderFallback = sources.getByRole("button", { name: "Check older sessions" });
      await expect(olderFallback).toBeVisible();
      await expect(sources.getByLabel("Allowed project", { exact: true })).toBeFocused();
      await expect(sources.getByLabel("Full session ID")).toHaveValue(moved);
      await expect(sources.getByLabel("Client for exact lookup")).toHaveAttribute("data-value", "claude");
      await expect(sources.getByLabel("Allowed project", { exact: true })).toBeFocused();
      await expect(sources.getByLabel("Allowed project", { exact: true })).toHaveAttribute("data-value", "");
      await expect(sources.getByRole("button", { name: "Check this project" })).toBeDisabled();
      await shot("history-id-fallback");
      await chooseMenu(sources.getByLabel("Allowed project", { exact: true }), project);
      await sources.getByRole("button", { name: "Check this project" }).click();
      await expect(sources.getByText(/Title unavailable · 56789def/)).toBeVisible();
      await sources.getByRole("button", { name: "Add this session" }).click();
      await sources.getByText("Individual start times and labels", { exact: true }).click();
      await expect(sources.getByRole("listitem").filter({ hasText: "56789abc" }).getByRole("paragraph")
        .filter({ hasText: "From now" })).toBeVisible();
      await sources.getByText("Individual start times and labels", { exact: true }).click();
      await sources.getByText("Individual start times and labels", { exact: true }).click();
      const older = sources.getByRole("listitem").filter({ hasText: "56789def" });
      await older.getByText("Edit start and label", { exact: true }).click();
      await older.getByLabel("Session label (optional)").fill("Studio handover");
      const startFrom = older.getByLabel("Start observing", { exact: true });
      await chooseMenu(startFrom, "date");
      await older.getByLabel(/Local date and time/).fill("2099-01-01T10:00");
      await expect(older.getByRole("button", { name: "Use for this session" })).toBeDisabled();
      await chooseMenu(startFrom, "all");
      await older.getByRole("button", { name: "Use for this session" }).click();
      await expect(older.getByRole("paragraph").filter({ hasText: "All available history" })).toBeVisible();
      await older.scrollIntoViewIfNeeded();
      if (touch) expect((await older.getByRole("button", { name: "Use for this session" }).boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await shot("historical-selection");
      await search.fill("Studio handover");
      const aliased = sources.getByRole("checkbox", { name: /Studio handover/ });
      await expect(aliased).toBeChecked();
      await aliased.scrollIntoViewIfNeeded();
      await shot("aliased-session-row");
      await search.fill("");
      await chooseMenu(sources.getByRole("button", { name: "Filter by client" }), "all");
      await sources.getByText("Older sessions and start times", { exact: true }).click();
      await sources.getByRole("radio", { name: "Entire projects" }).click();
      await expect(sources.getByRole("radio", { name: "Entire projects", checked: true })).toHaveCSS("background-color", "rgb(255, 255, 255)");
      await expect(sources.getByRole("radio", { name: "Sessions", checked: false })).toHaveCSS("color", "rgb(68, 64, 60)");
      await shot("projects-mode");
      await chooseMenu(sources.getByRole("button", { name: "Filter by client" }), "codex");
      await sources.getByRole("checkbox", { name: /Studio project/ }).click();
      const sourceApproval = page.getByRole("dialog", { name: "Confirm source change" });
      await sourceApproval.getByRole("button", { name: "Cancel" }).click();
      await expect(sources.getByText("2 selected", { exact: true })).toBeVisible();
      await chooseMenu(sources.getByRole("button", { name: "Filter by client" }), "claude");
      await expect(sourceApproval).toHaveCount(0);
      await chooseMenu(sources.getByRole("button", { name: "Filter by client" }), "codex");
      await sources.getByRole("checkbox", { name: /Studio project/ }).click();
      await sourceApproval.getByRole("button", { name: "Allow entire project" }).click();
      await expect(sources.getByText("3 selected", { exact: true })).toBeVisible();
      await sources.getByRole("radio", { name: "Sessions", exact: true }).click();
      const lastSession = sources.getByRole("checkbox", { name: /Synthetic Codex session 25/ });
      await lastSession.scrollIntoViewIfNeeded();
      if (touch) await lastSession.tap(); else await lastSession.click();
      await expect(sourceApproval).toBeInViewport();
      await expect.poll(() => sourceApproval.evaluate((element) => element.contains(document.activeElement))).toBe(true);
      await expect(page.getByRole("button", { name: "Next", exact: true })).toHaveCount(0);
      await shot("source-confirmation");
      await sourceApproval.getByRole("button", { name: "Cancel" }).click();
      await expect(sources.getByText("3 selected", { exact: true })).toBeVisible();
      await nextButton.click();
      const place = page.getByTestId("assistant-wizard-step-place");
      await place.getByLabel("Name", { exact: true }).fill("Release watcher");
      await expect(place.getByLabel(/Weekly budget in USD/)).toHaveCSS("background-color", "rgb(255, 255, 255)");
      await expect(place.getByLabel(/used in folder names/)).toBeHidden();
      await place.getByText("Folder identifier", { exact: true }).click();
      await expect(place.getByLabel(/used in folder names/)).toHaveValue("release-watcher");
      await place.getByText("Folder identifier", { exact: true }).click();
      await place.getByLabel("Name", { exact: true }).focus();
      await shot("settings");
      await place.getByLabel("Learning focus (optional)").fill("How I review releases");
      await place.getByTestId("assistant-wizard-back").click();
      await expect(sources.getByText("3 selected", { exact: true })).toBeVisible();
      await sources.getByTestId("assistant-wizard-next").click();
      await expect(place.getByLabel("Learning focus (optional)")).toHaveValue("How I review releases");
      const start = place.getByRole("checkbox", { name: "Start Leadwright after saving" });
      await expect(start).not.toBeChecked();
      const switchThumb = () => start.evaluate((element) => getComputedStyle(element, "::before").backgroundColor);
      expect(await switchThumb()).toBe("rgb(255, 255, 255)");
      await start.check();
      expect(await switchThumb()).toBe("rgb(255, 255, 255)");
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
      await expect(place.getByRole("button", { name: "Creating…" })).toBeDisabled();
      await expect(place.getByText(/Checking access and creating/)).toBeVisible();
      await shot("pending");
      finishCreate();
      await expect(page.getByRole("heading", { name: "Release watcher is ready to watch" })).toBeVisible();
      await expect(page.getByText("Leadwright will pick it up automatically.", { exact: false })).toBeVisible();
      expect(created).toBe(1);
      await shot("created");
    } finally {
      await context.close();
    }
  });
}
