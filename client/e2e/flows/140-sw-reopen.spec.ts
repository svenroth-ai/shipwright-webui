/*
 * 140-sw-reopen.spec.ts — "Re-open" of a delivered Shipwright 2.0 change (FR-01.01): the card menu opens
 * "New change" naming the earlier change, the start refers to it, and the new change's page names it. Real
 * browser and server; a stub `sw.py` in a throwaway repository records what it was started with.
 */
import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";

const REFUSAL = "Change shipped was not found among the project's delivered changes";

const change = (id: string, over: Record<string, unknown> = {}) => ({
  schema_version: 1,
  id,
  title: `Title of ${id}`,
  intent: `Intent of ${id}`,
  next_step: "implement",
  reason: "Commit the implementation",
  stop: null,
  open_decisions: [],
  delivery: { status: "not delivered", date: null, revision: null },
  unavailable: null,
  reopens: null,
  ...over,
});

const STATUS = {
  schema_version: 1,
  changes: [
    change("shipped", {
      next_step: "Delivered",
      delivery: { status: "delivered", date: "2026-12-20T10:00:00+01:00", revision: "abc1234def" },
    }),
    change("resting", { run_active: false }),
  ],
  campaigns: [],
};

/* Answers `status` and `start` as the core does, from status.json; `refuse` makes the start refuse. */
const STUB = `
import json, subprocess, sys
from pathlib import Path

args = sys.argv[1:]
if "status" in args:
    data = json.loads(Path("status.json").read_text(encoding="utf-8"))
    named = [a for a in args[args.index("status") + 1:] if a != "--json"]
    found = [c for c in data["changes"] if named and c["id"] == named[0]]
    print(json.dumps(found[0] if named else data))
elif "start" in args:
    with open("calls.jsonl", "a", encoding="utf-8") as calls:
        calls.write(json.dumps(args) + "\\n")
    if Path("refuse").exists():
        print(json.dumps({"step": "stop", "reason": ${JSON.stringify(REFUSAL)}}))
        sys.exit(2)
    new = args[args.index("--") - 1]
    subprocess.run(["git", "worktree", "add", "-q", "-b", "change/" + new, ".worktrees/" + new], check=True)
    data = json.loads(Path("status.json").read_text(encoding="utf-8"))
    made = dict(data["changes"][1], id=new, title=args[-1], intent=args[-1])
    made["reopens"] = args[args.index("--reopens") + 1] if "--reopens" in args else None
    data["changes"].append(made)
    Path("status.json").write_text(json.dumps(data), encoding="utf-8")
`;

test.describe("Re-open of a delivered Shipwright 2.0 change", () => {
  let repo = "";
  let projectId = "";

  test.setTimeout(90_000);

  test.beforeEach(async ({ request }) => {
    repo = await makeTaskCwd("iterate-e2e-sw-reopen-");
    await fs.writeFile(path.join(repo, "status.json"), JSON.stringify(STATUS));
    await fs.writeFile(path.join(repo, "sw.py"), STUB);
    const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
    git("init", "-q", "-b", "main");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "add", "sw.py");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "-qm", "Create the project");
    const res = await request.post("/api/projects", { data: { name: "Reopen Repo", path: repo, profile: "custom" } });
    projectId = ((await res.json()) as { data: { id: string } }).data.id;
    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
  });

  test.afterEach(async ({ request }) => {
    if (projectId) await request.delete(`/api/projects/${projectId}`);
    projectId = "";
    await cleanupCwd(repo);
  });

  const id = (name: string) => `sw:${projectId}:${name}`;
  const calls = async () =>
    (await fs.readFile(path.join(repo, "calls.jsonl"), "utf-8").catch(() => "")).split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]);

  async function openDialog(page: Page) {
    await page.goto(`/?view=board&projectId=${projectId}`);
    await expect(page.getByTestId(`task-card-${id("shipped")}`)).toBeVisible({ timeout: 30_000 });
    await page.getByTestId(`task-card-menu-${id("shipped")}`).click();
    await page.getByTestId(`task-card-sw-reopen-${id("shipped")}`).click();
    await expect(page.getByTestId("new-issue-reopens")).toHaveText("Re-opens Title of shipped");
  }

  // @covers FR-01.01
  test("starts a new change that refers to the earlier one, and its page names it", async ({ page }) => {
    await openDialog(page);
    await expect(page.getByTestId("new-issue-title-input")).toHaveValue("");
    await expect(page.getByTestId("new-issue-title-input")).toBeEditable();
    await page.getByTestId("new-issue-title-input").fill("Do it again");
    await page.getByTestId("new-issue-launch-btn").click();
    await expect(page).toHaveURL(new RegExp(`/tasks/sw:${projectId}:do-it-again$`), { timeout: 30_000 });
    expect((await calls()).map((a) => a.slice(a.indexOf("start"), a.indexOf("--")))).toEqual([["start", "--reopens", "shipped", "do-it-again"]]);
    const row = page.getByTestId("env-reopens");
    await expect(row).toContainText("Title of shipped", { timeout: 30_000 });
    await row.getByRole("link").click();
    await expect(page).toHaveURL(new RegExp(`/tasks/sw:${projectId}:shipped$`));
    await expect(page.getByTestId("env-reopens")).toHaveCount(0);
    // The page's own menu offers it for the delivered change.
    await page.getByTestId("task-detail-menu-trigger").click();
    await page.getByRole("menuitem", { name: "Re-open" }).click();
    await expect(page.getByTestId("new-issue-reopens")).toHaveText("Re-opens Title of shipped");
  });

  // @covers FR-01.01
  test("shows why sw refused, and starts nothing", async ({ page }) => {
    await fs.writeFile(path.join(repo, "refuse"), "");
    await openDialog(page);
    await page.getByTestId("new-issue-title-input").fill("Do it again");
    await page.getByTestId("new-issue-launch-btn").click();
    await expect(page.getByTestId("new-issue-error")).toContainText(REFUSAL, { timeout: 30_000 });
    await expect(page.getByTestId("new-issue-reopens")).toBeVisible();
    expect(await fs.readdir(repo)).not.toContain(".worktrees");
    await page.getByTestId("new-issue-modal-close").click();
    await expect(page.getByTestId(`task-card-${id("do-it-again")}`)).toHaveCount(0);
    await expect(page).not.toHaveURL(/\/tasks\//);
  });
});
