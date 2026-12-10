import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import { cleanupProject, cleanupTask, seedProject, setActiveProject } from "../helpers/fixtures";

function presetAction(id: string, label: string, runtimeDefault: "claude" | "codex") {
  return {
    id, label, kind: "external_launch", runtime_default: runtimeDefault,
    command_template: "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs}{task.description?}",
    modal_fields: ["title", "description", "runtime"],
  };
}

const claudeAction = presetAction("new-chat", "New with Claude", "claude");
const codextenderAction = presetAction("new-chat-codextender", "New with Codextender", "codex");

async function saveRuntime(page: Page, request: APIRequestContext, testInfo: TestInfo, choice?: ReturnType<typeof presetAction> | "keyboard") {
  const action = choice === "keyboard" ? undefined : choice;
  const project = await seedProject(request, { name: "plain-session-runtime", adopted: true });
  let taskId: string | undefined;
  try {
    await page.route(/\/api\/settings$/, async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({ response, json: { ...body, data: {
        ...body.data, codexAvailability: "both", codexIntegrationMode: "codextender",
        runtimeDefault: action?.runtime_default === "claude" ? "codex" : "claude",
      } } });
    });
    if (action) {
      const upload = await request.post(`/api/projects/${project.projectId}/actions-upload`, {
        data: {
          schemaVersion: 1, defaults: { autonomy: "guided" },
          phases: [{ id: "dev", label: "Development" }],
          actions: [claudeAction, codextenderAction], preview: { enabled: false },
        },
      });
      expect(upload.ok(), await upload.text()).toBeTruthy();
    }
    await setActiveProject(page, project.projectId);
    await page.goto("/");
    if (action) {
      await page.getByTestId("create-menu-caret").click();
      await expect(page.getByRole("menuitem", { name: claudeAction.label })).toBeVisible();
      await expect(page.getByRole("menuitem", { name: codextenderAction.label })).toBeVisible();
      await page.getByRole("menuitem", { name: action.label }).click();
    } else {
      await page.getByTestId("plain-claude-button").click();
    }
    const dialog = page.getByRole("dialog");
    const runtime = action?.runtime_default ?? "codex";
    if (!action) {
      await expect(dialog.getByRole("radio", { name: "Claude" })).toBeChecked();
      if (choice === "keyboard") {
        await dialog.getByRole("radio", { name: "Claude" }).press("ArrowRight");
        const codex = dialog.getByRole("radio", { name: "Codex" });
        await expect(codex).toBeFocused();
        await expect(codex).toHaveCSS("outline-color", "rgb(14, 122, 107)");
      } else {
        await dialog.getByRole("radio", { name: "Codex" }).click();
      }
    }
    await expect(dialog.getByRole("radio", { name: runtime === "codex" ? "Codex" : "Claude" })).toBeChecked();
    await dialog.getByTestId("new-issue-title-input").fill("Plain session runtime test");
    await dialog.screenshot({ path: testInfo.outputPath("runtime-choice.png") });
    const created = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname === "/api/external/tasks"
    );
    await dialog.getByTestId("new-issue-save-btn").click();
    const response = await created;
    expect(response.ok(), await response.text()).toBeTruthy();
    const { task } = await response.json();
    taskId = task.taskId;
    const saved = await request.get(`/api/external/tasks/${taskId}`);
    expect(saved.ok()).toBeTruthy();
    const savedTask = (await saved.json()).task;
    expect(savedTask).toMatchObject({ runtime, actionId: action?.id ?? "new-plain" });
    expect(savedTask.codexIntegrationMode).toBe(action?.runtime_default === "codex" ? "codextender" : undefined);
  } finally {
    await cleanupTask(request, taskId);
    await cleanupProject(request, project);
  }
}

// @covers FR-01.74/AC09
test("Plain Claude saves the selected runtime", async ({ page, request }, testInfo) => {
  await saveRuntime(page, request, testInfo);
});

// @covers FR-01.74/AC09
test("Plain Claude saves the keyboard-selected runtime", async ({ page, request }, testInfo) => {
  await saveRuntime(page, request, testInfo, "keyboard");
});

// @covers FR-01.74/AC10
test("New with Claude saves the Claude preset", async ({ page, request }, testInfo) => {
  await saveRuntime(page, request, testInfo, claudeAction);
});

// @covers FR-01.74/AC10
test("New with Codextender saves the Codex preset", async ({ page, request }, testInfo) => {
  await saveRuntime(page, request, testInfo, codextenderAction);
});
