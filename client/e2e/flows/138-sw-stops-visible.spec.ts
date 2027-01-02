/*
 * 138-sw-stops-visible.spec.ts — every stopped Shipwright 2.0 change is in the Inbox with its way on (FR-01.04):
 * a question, a stop that only needs resuming, and a run that ended on a review it could not run, which records no
 * stop. A running and a delivered change are not listed. Real browser and server, real working copies, and a stub
 * `sw.py` that answers from a file; no review and no author runs.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { test, expect, type APIRequestContext } from "@playwright/test";
import { makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";

// The sentence as the core prints it (tools/sw_reviewer.py); the Inbox says it in its own words.
const UNAVAILABLE = "Reviewer unavailable: the invented reviewer is off. After resolution, continue with sw loop no-reviewer.";
const SAID = 'The step "Review cross" could not run.';

const STUB = `import json, sys
args = sys.argv[1:]
status = json.load(open(STATUS, encoding="utf-8"))
if args[:1] == ["loop"]:
    print(json.dumps({"step": "review-cross", "reason": "announced"}))
    print(json.dumps({"step": "review-cross", "reason": ${JSON.stringify(UNAVAILABLE)}}))
    sys.exit(3)
elif args[:1] == ["status"] and args[1] != "--json":
    print(json.dumps(dict(next(c for c in status["changes"] if c["id"] == args[1]), schema_version=1)))
else:
    print(json.dumps(status))
`;

const change = (id: string, over: Record<string, unknown>) => ({
  id,
  title: `Title of ${id}`,
  intent: `Intent of ${id}`,
  next_step: "stop",
  reason: "x",
  stop: null,
  run_active: false,
  open_decisions: [],
  delivery: { status: "not delivered", date: null, revision: null },
  unavailable: null,
  ...over,
});
const CHANGES = [
  change("asks", {
    stop: "Which way?",
    question: { question: "Which way?", answer_kind: "decision", decision: { id: "d-1", type: "product", question: "Which way?", affected: ["FR-1"] } },
  }),
  change("held", { stop: "Stopped by the operator", question: { question: "Stopped by the operator", answer_kind: "resume" } }),
  change("running", { next_step: "implement", run_active: true }),
  change("shipped", { next_step: "Delivered", delivery: { status: "delivered", date: "2026-12-20T10:00:00+01:00", revision: "abc1234" } }),
  change("no-reviewer", { next_step: "review-cross" }),
];

const inboxOf = async (request: APIRequestContext, projectId: string) =>
  ((await (await request.get("/api/external/inbox", { headers: { "x-shipwright-inbox": "open" } })).json()) as { items: { projectId?: string; refId?: string }[] })
    .items.filter((i) => i.projectId === projectId)
    .map((i) => i.refId)
    .sort();

test.describe("Stopped Shipwright 2.0 changes", () => {
  let repo = "";
  let projectId = "";

  test.beforeEach(async ({ request }) => {
    repo = await makeTaskCwd("iterate-e2e-sw-stops-");
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid", ...args], { cwd: repo });
    await fs.writeFile(path.join(repo, "sw.py"), STUB.replace("STATUS", JSON.stringify(path.join(repo, "status.json"))));
    await fs.writeFile(path.join(repo, ".gitignore"), "status.json\n.wt/\n");
    await fs.writeFile(path.join(repo, "status.json"), JSON.stringify({ schema_version: 1, changes: CHANGES, campaigns: [] }));
    git("init", "-b", "main");
    git("add", "sw.py", ".gitignore");
    git("commit", "-m", "stub");
    git("worktree", "add", ".wt", "-b", "change/no-reviewer");
    const res = await request.post("/api/projects", { data: { name: "Stops Repo", path: repo, profile: "custom" } });
    projectId = ((await res.json()) as { data: { id: string } }).data.id;
    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
  });

  test.afterEach(async ({ request }) => {
    await request.put("/api/settings", { data: { taskView: "terminal" } });
    if (projectId) await request.delete(`/api/projects/${projectId}`);
    projectId = "";
    await cleanupCwd(repo);
  });

  for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
    // @covers FR-01.04
    test(`lists every stop with its reason and its way on (${name})`, async ({ page, request }, info) => {
      await page.setViewportSize(viewport);
      await expect.poll(() => inboxOf(request, projectId), { timeout: 30_000 }).toEqual(["asks", "held"]);

      // The run ends on a review it cannot run: no stop is recorded, and the header offers Resume again.
      await page.goto(`/tasks/sw:${projectId}:no-reviewer`);
      const resume = page.getByTestId("cta-sw-resume");
      await resume.click({ timeout: 30_000 });
      await expect.poll(() => inboxOf(request, projectId), { timeout: 30_000 }).toEqual(["asks", "held", "no-reviewer"]);
      await expect(resume).toBeEnabled({ timeout: 30_000 });

      await page.goto("/inbox");
      const row = (id: string) => page.getByTestId(`inbox-card-swq:${projectId}:stop:${id}`);
      await expect(row("no-reviewer")).toContainText(SAID, { timeout: 30_000 });
      await expect(row("held")).toContainText("Stopped by the operator");
      await expect(row("asks")).toContainText("Which way?");
      for (const id of ["running", "shipped"]) await expect(row(id)).toHaveCount(0);
      if (name === "desktop") {
        const total = ((await (await request.get("/api/external/inbox")).json()) as { items: unknown[] }).items.length;
        await expect(page.getByRole("link", { name: /^Inbox/ })).toContainText(String(total));
      }
      await page.screenshot({ path: info.outputPath(`inbox-${name}.png`) });
      const noCommand = async () => {
        await expect(page.locator("body")).not.toContainText("sw loop");
        await expect(page.locator('[title*="sw loop"]')).toHaveCount(0);
      };
      await noCommand();
      // The details of the row, where the whole text of an entry is shown.
      await page.getByTestId(`inbox-row-title-swq:${projectId}:stop:no-reviewer`).click();
      await expect(page.getByText("No decision is needed. Resume starts a run.")).toBeVisible();
      await noCommand();

      await page.goto(`/tasks/sw:${projectId}:held`);
      await expect(page.getByTestId("cta-sw-resume")).toBeVisible({ timeout: 30_000 });
      await page.screenshot({ path: info.outputPath(`header-${name}.png`) });

      // The chat of the change says the review that could not run in the same words, not in the core's.
      await request.put("/api/settings", { data: { taskView: "chat" } });
      await page.goto(`/tasks/sw:${projectId}:no-reviewer`);
      await expect(page.getByTestId("chat-feed-notice").filter({ hasText: SAID })).toBeVisible({ timeout: 30_000 });
      await noCommand();
      await page.screenshot({ path: info.outputPath(`chat-${name}.png`) });
    });
  }
});
