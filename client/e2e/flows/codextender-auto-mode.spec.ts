import { stripVTControlCharacters } from "node:util";
import { expect, test } from "@playwright/test";
import { apiUrl } from "../helpers/env";
import { cleanupProject, cleanupTask, seedProject } from "../helpers/fixtures";
import { assertIsolatedStore, patchStoreRow } from "../helpers/isolated-store";
import { attachWsCapture, isTerminalSocket, tryParseEnvelope } from "../helpers/ws-capture";

// Live, opt-in: requires Claude Code, an authenticated local Codextender
// proxy, and the WebUI's CODEXTENDER_AUTH_TOKEN. The task and project are
// disposable; the proxy gets only a synthetic fixture and a read-only prompt.
test.skip(process.env.SHIPWRIGHT_E2E_CODEXTENDER_LIVE !== "1", "Requires the live local Codextender classifier");

// @covers FR-01.74
test("WebUI Launch reaches the Codextender auto mode server without the billing notice", async ({ page, request }) => {
  const manualTrust = process.env.SHIPWRIGHT_E2E_CODEXTENDER_MANUAL_TRUST === "1";
  test.setTimeout(manualTrust ? 0 : 120_000);
  assertIsolatedStore();
  const project = await seedProject(request, { name: "Auto mode probe", files: { "probe.txt": "AUTO_MODE_FIXTURE" } });
  let taskId: string | undefined;
  try {
    const taskResponse = await request.post(apiUrl("/api/external/tasks"), {
      data: { title: "Auto mode probe", cwd: project.path, projectId: project.projectId, runtime: "codex" },
    });
    expect(taskResponse.ok()).toBeTruthy();
    const { task } = (await taskResponse.json()) as { task: { taskId: string } };
    taskId = task.taskId;
    // Pin the fixture's runtime without changing global WebUI settings.
    patchStoreRow(task.taskId, { codexIntegrationMode: "codextender" });

    const ws = attachWsCapture(page);
    await page.goto(`/tasks/${task.taskId}`);
    const terminal = page.getByTestId("embedded-terminal");
    await expect(terminal).toHaveAttribute("data-ws-ready", "true", { timeout: 30_000 });
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith(`/tasks/${task.taskId}/launch`) && r.request().method() === "POST", { timeout: 15_000 }),
      page.getByTestId("cta-launch-in-terminal").click({ timeout: 10_000 }),
    ]);
    expect(response.ok(), `WebUI launch HTTP ${response.status()}`).toBeTruthy();

    const screen = terminal.locator(".xterm-rows");
    const input = terminal.locator(".xterm-helper-textarea");
    const theme = /Choose the text style/i;
    const trust = /Yes, I trust this folder/i;
    const prompt = /auto mode on/i;
    const enter = async () => {
      await input.focus();
      await page.keyboard.press("Enter");
    };
    const safety = /Press Enter to continue/i;
    await expect(screen).toContainText(/Choose the text style|Press Enter to continue|Yes, I trust this folder|auto mode on/i, { timeout: 25_000 });
    if (theme.test(await screen.innerText())) {
      await enter();
      await expect(screen).toContainText(/Press Enter to continue|Yes, I trust this folder|auto mode on/i, { timeout: 15_000 });
    }
    if (safety.test(await screen.innerText())) {
      await enter();
      await expect(screen).toContainText(/Yes, I trust this folder|auto mode on/i, { timeout: 15_000 });
    }
    if (trust.test(await screen.innerText()) && manualTrust) {
      // Headed diagnostic: let the operator handle the disposable trust menu.
      // The same status and billing assertions still run after resuming.
      console.log("In Chromium, trust the sw-e2e-project folder, then click Resume in Playwright Inspector.");
      await page.pause();
    } else if (trust.test(await screen.innerText())) {
      // Only trust the disposable project created above. Claude Code selects
      // "No, exit" by default in a fresh profile.
      const acceptTrust = /❯\s*Yes, I trust this folder/i;
      if (!acceptTrust.test(await screen.innerText())) {
        await expect(screen).toContainText(/❯\s*No, exit/i);
        await input.focus();
        await page.keyboard.press("ArrowDown");
      }
      await expect(screen).toContainText(acceptTrust);
      await enter();
    }
    await expect(screen).toContainText(prompt, { timeout: 25_000 });
    // Read first: /status opens a modal terminal screen that intercepts input.
    await input.focus();
    await page.keyboard.insertText("Use the Read tool once to read probe.txt, then reply with the file contents.");
    await page.keyboard.press("Enter");
    await expect(screen).toContainText("AUTO_MODE_FIXTURE", { timeout: 45_000 });

    await input.focus();
    await page.keyboard.insertText("/status");
    await page.keyboard.press("Enter");
    const status = /Auto mode server:\s*Enabled/i;
    await expect(screen).toContainText(status, { timeout: 25_000 });
    console.log((await screen.innerText()).match(status)?.[0]);

    const billingNotice = /not\s+eligible\s+for\s+classifier\s+billing|isn.t\s+eligible\s+for\s+classifier\s+billing|auto\s+mode[\s\S]{0,100}billing\s+changes/i;
    const traffic = stripVTControlCharacters(ws.frames
      .filter((f) => f.kind === "rx" && isTerminalSocket(f.url, task.taskId))
      .map((f) => tryParseEnvelope(f.text))
      .map((env) => env?.type === "data" && typeof env.payload === "string" ? env.payload : "")
      .join(""));
    expect(traffic.match(billingNotice)?.[0] ?? "", "billing notice in terminal output").toBe("");
    await expect(screen).not.toContainText(billingNotice);
    console.log("Classifier billing notice: not observed");
  } finally {
    await cleanupTask(request, taskId);
    await cleanupProject(request, project);
  }
});
