/*
 * 134-sw-stop-and-unread.spec.ts — what the task page of a Shipwright 2.0 change says after "Stop run" and for a
 * change that cannot be read (FR-01.01). Real browser and server, a real working copy, and a stub `sw.py` that
 * answers from a file; nothing is stopped for real.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";

const STUB = `import json, sys
args = sys.argv[1:]
status = json.load(open(STATUS, encoding="utf-8"))
if args[:1] == ["stop"]:
    print(json.dumps({"step": "stop-requested", "reason": "The stop takes effect after the current step: x"}))
elif args[:1] == ["status"] and args[1] != "--json":
    print(json.dumps(dict(next(c for c in status["changes"] if c["id"] == args[1]), schema_version=1)))
else:
    print(json.dumps(status))
`;

const change = (id: string, over: Record<string, unknown>) => ({
  id,
  title: `Title of ${id}`,
  intent: `Intent of ${id}`,
  next_step: "implement",
  reason: "Commit the implementation",
  stop: null,
  open_decisions: [],
  delivery: { status: "not delivered", date: null, revision: null },
  unavailable: null,
  ...over,
});
const unread = { next_step: null, reason: null, unavailable: "GitHub cannot be read", run_active: false };

test.describe("Task page of a Shipwright 2.0 change", () => {
  let repo = "";
  let projectId = "";
  const write = (over: Record<string, unknown>[]) =>
    fs.writeFile(
      path.join(repo, "status.json"),
      JSON.stringify({ schema_version: 1, changes: [change("working", { run_active: true, ...over[0] }), change("unread", { ...unread, ...over[1] })], campaigns: [] }),
    );

  test.beforeEach(async ({ request }) => {
    repo = await makeTaskCwd("iterate-e2e-sw-stop-");
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid", ...args], { cwd: repo });
    await fs.writeFile(path.join(repo, "sw.py"), STUB.replace("STATUS", JSON.stringify(path.join(repo, "status.json"))));
    await fs.writeFile(path.join(repo, ".gitignore"), "status.json\n.wt/\n");
    git("init", "-b", "main");
    git("add", "sw.py", ".gitignore");
    git("commit", "-m", "stub");
    git("worktree", "add", ".wt", "-b", "change/working");
    await write([{}, {}]);
    const res = await request.post("/api/projects", { data: { name: "Stop Repo", path: repo, profile: "custom" } });
    projectId = ((await res.json()) as { data: { id: string } }).data.id;
    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
  });

  test.afterEach(async ({ request }) => {
    if (projectId) await request.delete(`/api/projects/${projectId}`);
    projectId = "";
    await cleanupCwd(repo);
  });

  for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
    // @covers FR-01.01
    test(`says that a stop was asked until the core reports it (${name})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/tasks/sw:${projectId}:working`);
      await page.getByTestId("task-detail-menu-trigger").click({ timeout: 30_000 });
      await page.getByText("Stop run after this step").click();
      const said = page.getByTestId("task-detail-stop-requested");
      await expect(said).toHaveText("Stop requested. It takes effect when the running step ends.");
      await expect(page.getByTestId("task-detail-menu-trigger")).toHaveCount(0);
      await write([{ run_active: false }, {}]);
      await expect(said).toHaveCount(0, { timeout: 40_000 });
    });

    // @covers FR-01.01
    test(`names why a change cannot be read and reads it again (${name})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/?view=board&projectId=${projectId}`);
      const line = page.getByTestId(`task-card-sw-unread-sw:${projectId}:unread`);
      if (name === "desktop") await expect(line).toHaveText("Shipwright 2.0 status could not be read: GitHub cannot be read", { timeout: 30_000 });
      await page.goto(`/tasks/sw:${projectId}:unread`);
      const row = page.getByTestId("task-detail-sw-unread");
      await expect(row).toContainText("Shipwright 2.0 status could not be read: GitHub cannot be read", { timeout: 30_000 });
      await expect(page.getByTestId("cta-sw-resume")).toHaveCount(0);
      await write([{}, { next_step: "implement", unavailable: null }]);
      await page.getByTestId("task-detail-sw-read-again").click();
      await expect(row).toHaveCount(0, { timeout: 20_000 });
    });
  }
});
