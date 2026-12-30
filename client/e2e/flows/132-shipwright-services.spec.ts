/*
 * 132-shipwright-services.spec.ts — 1.0 files left in a project that was set to
 * Shipwright 2.0 are not shown, and Triage lists the findings of the 2.0 status
 * export, read only (FR-01.01, FR-01.30). Real browser, server and status
 * command (a small stand-in sw.py with invented findings).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";

test.describe("1.0 services by Shipwright version", () => {
  let repo = "";
  let projectId = "";

  /** A stand-in sw.py that prints a status export with these findings. */
  const writeStatus = (openFindings: unknown[], changes: unknown[] = []) => {
    const status = { schema_version: 1, changes, findings_evaluated_on: "2026-12-29", open_findings: openFindings };
    writeFileSync(path.join(repo, "sw.py"), [
      "import sys",
      `if sys.argv[1] == "grade": print('{"gradeable": false}')`,
      `else: print(${JSON.stringify(JSON.stringify(status))})`,
      "",
    ].join("\n"));
  };

  test.beforeEach(async ({ request }) => {
    repo = await makeTaskCwd("iterate-e2e-sw-services-");
    mkdirSync(path.join(repo, ".shipwright"), { recursive: true });
    const row = {
      event: "append", id: "trg-0000e2e1", ts: "2026-06-01T08:00:00Z", originalTs: "2026-06-01T08:00:00Z",
      source: "drift", severity: "medium", kind: "bug", title: "Left over from 1.0", detail: "old row",
    };
    writeFileSync(path.join(repo, ".shipwright", "triage.jsonl"), `${JSON.stringify(row)}\n`);
    const res = await request.post("/api/projects", { data: { name: "Services Repo", path: repo, profile: "custom" } });
    projectId = ((await res.json()) as { data: { id: string } }).data.id;
  });

  test.afterEach(async ({ request }) => {
    if (projectId) await request.delete(`/api/projects/${projectId}`);
    projectId = "";
    await cleanupCwd(repo);
  });

  // @covers FR-01.01
  test("shows the old triage row for 1.0 and the empty state for 2.0", async ({ page, request }) => {
    writeStatus([]);
    await page.goto(`/triage?projectId=${projectId}`);
    await expect(page.getByText("Left over from 1.0").first()).toBeVisible();

    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    await page.reload();
    await expect(page.getByRole("navigation").first()).toBeVisible();
    await expect(page.getByText("Left over from 1.0")).toHaveCount(0);

    await expect
      .poll(async () => ((await (await request.get(`/api/triage/${projectId}`)).json()) as { items: unknown[] }).items, {
        timeout: 30_000,
      })
      .toEqual([]);
    const compliance = await request.get(`/api/external/projects/${projectId}/compliance`);
    expect(await compliance.json()).toEqual({ status: "missing" });
    await page.screenshot({ path: "../.shipwright/runtime/triage-2.png" });
  });

  // @covers FR-01.59
  test("offers no 1.0 grade tool for a 2.0 project in the gallery and says why it is ungraded", async ({ page, request }) => {
    writeStatus([]);
    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    await page.goto("/projects");
    await expect(page.getByTestId(`projects-card-${projectId}-empty`)).toHaveText("No runs yet.");
    await expect(page.getByTestId(`projects-gradeit-${projectId}`)).toHaveCount(0);
    await page.goto(`/projects/${projectId}/log`);
    await expect(page.getByTestId("captains-drawer")).toContainText("could not measure");
  });

  // @covers FR-01.30
  test("lists the findings of a 2.0 project, read only", async ({ page, request }) => {
    writeStatus([

        { id: "F-101", state: "open", title: "Invented 2.0 finding", location: "app.py", source: "local",
          owner: null, needs_decision: true, rule: "R-1", first_seen: "2026-12-01T00:00:00+00:00",
          return_date: null, due: false },
        { id: "F-103", state: "deferred", title: "Invented parked finding", location: "b.py", source: "local",
          owner: null, needs_decision: false, rule: null, first_seen: "2026-12-02T00:00:00+00:00",
          return_date: "2099-01-31", due: false },
        { file: "F-102.json", unavailable: "The record is not JSON." },
    ]);
    await page.goto(`/triage?projectId=${projectId}`);
    await expect(page.getByText("Left over from 1.0").first()).toBeVisible();

    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    await page.reload();
    await expect(page.getByText("Invented 2.0 finding").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Unreadable record: F-102.json").first()).toBeVisible();
    await expect(page.getByText("Left over from 1.0")).toHaveCount(0);
    await expect(page.getByTestId("triage-card-fix-now-F-101")).toBeEnabled();
    await expect(page.getByTestId("triage-card-promote-F-101")).toBeDisabled();
    await expect(page.locator('[data-testid^="triage-card-"][data-testid*="unreadable:"]')).toHaveCount(0);
    await expect(page.getByTestId("triage-card-dismiss-F-101")).toBeDisabled();
    await expect(page.getByTestId("triage-snooze-menu-F-101")).toBeDisabled();
    await expect(page.getByTestId("triage-quick-edit-trigger-F-101")).toBeDisabled();
    await expect(page.locator('[data-testid^="triage-severity-"]:not([data-testid="triage-severity-legend"])')).toHaveCount(0);
    const rows = (await (await request.get(`/api/triage/${projectId}`)).json()) as { items: Record<string, unknown>[] };
    expect(rows.items.find((i) => i.id === "F-101")).toMatchObject({ severity: "", kind: "", suggestedDomain: "" });
    expect(rows.items.find((i) => i.id === "F-103")).toMatchObject({ status: "snoozed", revisitAt: "2099-01-31" });

    for (const action of ["dismiss", "snooze", "amend"]) {
      expect((await request.post(`/api/triage/${projectId}/${action}`, { data: {} })).status(), action).toBe(409);
    }
    const promote = await request.post(`/api/triage/${projectId}/promote`, { data: {} });
    expect(promote.status()).toBe(409);
    await page.screenshot({ path: "../.shipwright/runtime/triage-2-findings.png" });
    await page.getByTestId("triage-item-unreadable:F-102.json-title").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByTestId("triage-fix-now")).toHaveCount(0);
    await expect(page.getByTestId("triage-action-reason")).toHaveCount(0);
  });

  // @covers FR-01.04
  test("lists the open product decisions of a 2.0 project in the Inbox", async ({ page }) => {
    const card = { question: "Is this the invented wording?", answer: "Yes.", proposal: "Invented proposal.", unavailable: null };
    writeStatus(
      [{ id: "F-201", state: "open", title: "Invented plain finding", needs_decision: false, due: false }],
      [{ id: "invented-change", intent: "x", next_step: "stop", confirmation: card },
        { id: "invented-stop", intent: "x", next_step: "stop", question: { question: "The invented test step failed three times in a row, and the loop stopped so that someone can look at the reason before it runs again.",
          answer_kind: "resume", decision: null, unavailable: null } }],
    );
    await page.request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    await page.goto("/inbox");
    const row = page.getByTestId(`inbox-card-swq:${projectId}:change:invented-change`);
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Invented plain finding")).toHaveCount(0);
    await page.screenshot({ path: "../.shipwright/runtime/inbox-2.png" });
    await page.getByTestId(`inbox-row-title-swq:${projectId}:change:invented-change`).click();
    await expect(page.getByText("Invented proposal.")).toBeVisible();
    await expect(page.getByTestId(`inbox-open-task-swq:${projectId}:change:invented-change`)).toHaveCount(0);
    await page.screenshot({ path: "../.shipwright/runtime/inbox-2-detail.png" });
    await page.keyboard.press("Escape");
    await page.getByTestId(`inbox-row-title-swq:${projectId}:stop:invented-stop`).click();
    await expect(page.getByText("No decision is needed. Resume clears the stop and starts a run.")).toBeVisible();
    await expect(page.getByTestId(`inbox-open-task-swq:${projectId}:stop:invented-stop`)).toHaveCount(0);
    await page.screenshot({ path: "../.shipwright/runtime/inbox-2-stop.png" });
  });
  // @covers FR-01.04
  test("confirms and answers a 2.0 question from the Inbox details, and shows a refusal", async ({ page }) => {
    const card = { decision_id: "invented-clarify", question: "Is this the invented wording?", answer: "Yes.", proposal: "Invented proposal.", delta_digest: "d1", unavailable: null };
    const asks = { id: "invented-answer", question: "Which invented way?", type: "engineering", affected: ["FR-01.01"] };
    const changes = [
      { id: "invented-change", intent: "x", next_step: "stop", confirmation: card },
      { id: "invented-stop", intent: "x", next_step: "stop", question: { question: asks.question, answer_kind: "decision", decision: asks, unavailable: null } },
    ];
    // A stand-in sw.py: `decide` keeps what it got on stdin and refuses the confirmation once; the run goes on in the worktree.
    writeFileSync(path.join(repo, "sw.py"), [
      "import json, os, sys",
      `changes = json.loads(${JSON.stringify(JSON.stringify(changes))})`,
      `root = ${JSON.stringify(repo)}`,
      "at = lambda name: os.path.join(root, name)",
      "if sys.argv[1] == 'decide':",
      "    data = sys.stdin.read()",
      "    if sys.argv[2] == 'invented-change' and not os.path.exists(at('refused')):",
      "        open(at('refused'), 'w').close()",
      `        print(json.dumps(dict(step="stop", reason="Invented refusal")), file=sys.stderr); sys.exit(2)`,
      "    open(at(sys.argv[2] + '.decided'), 'w').write(data)",
      "elif sys.argv[1] == 'resume': open(at(sys.argv[2] + '.resumed'), 'w').close()",
      "elif sys.argv[1] == 'loop': open(at(sys.argv[2] + '.looped'), 'w').close()",
      "elif sys.argv[1] == 'status' and len(sys.argv) > 3:",
      "    c = next(c for c in changes if c['id'] == sys.argv[2])",
      "    went = os.path.exists(at(c['id'] + '.resumed'))",
      "    print(json.dumps(dict(c, schema_version=1, run_active=False, next_step='plan' if went else c['next_step'], question=None if went else c.get('question'))))",
      "elif sys.argv[1] == 'grade': print(json.dumps(dict(gradeable=False)))",
      "else:",
      "    left = [c for c in changes if not os.path.exists(at(c['id'] + '.decided'))]",
      "    print(json.dumps(dict(schema_version=1, changes=left)))",
      "",
    ].join("\n"));
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=a@b.invalid", "-c", "user.name=a", ...args], { cwd: repo });
    git("init", "-q");
    git("add", "sw.py");
    git("commit", "-qm", "stand-in");
    git("worktree", "add", "-q", ".worktrees/invented-stop", "-b", "change/invented-stop");
    await page.request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    await page.goto("/inbox");
    const id = `swq:${projectId}:change:invented-change`;
    await page.getByTestId(`inbox-row-title-${id}`).click({ timeout: 30_000 });
    await page.getByTestId(`inbox-sw-approve-${id}`).click();
    await expect(page.getByTestId(`inbox-sw-error-${id}`)).toContainText("Invented refusal");
    await page.screenshot({ path: "../.shipwright/runtime/inbox-2-refused.png" });
    await page.getByTestId(`inbox-sw-approve-${id}`).click();
    await expect(page.getByTestId(`inbox-row-title-${id}`)).toHaveCount(0, { timeout: 30_000 });
    expect(JSON.parse(readFileSync(path.join(repo, "invented-change.decided"), "utf8"))).toEqual({ id: "invented-clarify", delta_digest: "d1", confirmation: true });

    const stop = `swq:${projectId}:stop:invented-stop`;
    await page.getByTestId(`inbox-row-title-${stop}`).click();
    await page.getByTestId(`inbox-sw-answer-input-${stop}`).fill("The left way.");
    await page.screenshot({ path: "../.shipwright/runtime/inbox-2-answer.png" });
    await page.getByTestId(`inbox-sw-send-${stop}`).click();
    await expect(page.getByTestId(`inbox-row-title-${stop}`)).toHaveCount(0, { timeout: 30_000 });
    expect(JSON.parse(readFileSync(path.join(repo, "invented-stop.decided"), "utf8"))).toEqual({ ...asks, answer: "The left way." });
    expect(existsSync(path.join(repo, "invented-stop.resumed"))).toBe(true);
    // The answer starts the run too.
    await expect.poll(() => existsSync(path.join(repo, "invented-stop.looped")), { timeout: 30_000 }).toBe(true);
  });

  // @covers FR-01.04
  test("shows the proposal before Approve from the row and the menu, and resumes a stop from the row", async ({ page }) => {
    const card = (id: string) => ({ decision_id: id, question: `Is ${id} right?`, answer: "Yes.", proposal: `Invented proposal of ${id}.`, delta_digest: "d1", confirmation_fingerprint: `f-${id}`, unavailable: null });
    const stop = { question: "The invented test step failed repeatedly.", answer_kind: "resume", decision: null, unavailable: null };
    const changes = [
      ...["invented-row", "invented-menu"].map((id) => ({ id, intent: "x", next_step: "stop", confirmation: card(id) })),
      { id: "invented-resume", intent: "x", next_step: "stop", question: stop },
    ];
    writeFileSync(path.join(repo, "sw.py"), [
      "import json, os, sys",
      `changes = json.loads(${JSON.stringify(JSON.stringify(changes))})`,
      `root = ${JSON.stringify(repo)}`, // the resume and the run work in the change's worktree
      "done = lambda i: os.path.exists(os.path.join(root, i + '.decided'))",
      "if sys.argv[1] == 'decide': open(sys.argv[2] + '.decided', 'w').write(sys.stdin.read())",
      "elif sys.argv[1] == 'resume': open(os.path.join(root, sys.argv[2] + '.decided'), 'w').write('{}')",
      "elif sys.argv[1] == 'loop': open(os.path.join(root, sys.argv[2] + '.looped'), 'w').close()",
      "elif sys.argv[1] == 'status' and len(sys.argv) > 3:",
      "    c = next(c for c in changes if c['id'] == sys.argv[2])",
      "    print(json.dumps(dict(c, schema_version=1, run_active=False, next_step='plan' if done(c['id']) else c['next_step'], question=None if done(c['id']) else c.get('question'))))",
      "elif sys.argv[1] == 'grade': print(json.dumps(dict(gradeable=False)))",
      "else: print(json.dumps(dict(schema_version=1, changes=[c for c in changes if not done(c['id'])])))",
      "",
    ].join("\n"));
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=a@b.invalid", "-c", "user.name=a", ...args], { cwd: repo });
    git("init", "-q");
    git("add", "sw.py");
    git("commit", "-qm", "stand-in");
    git("worktree", "add", "-q", ".worktrees/invented-resume", "-b", "change/invented-resume");
    await page.request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    await page.goto("/inbox");
    const decided = (id: string) => JSON.parse(readFileSync(path.join(repo, `${id}.decided`), "utf8"));
    const row = `swq:${projectId}:change:invented-row`;
    await page.getByTestId(`inbox-row-title-${row}`).hover({ timeout: 30_000 });
    await page.getByTestId(`inbox-row-review-${row}`).click();
    await expect(page.getByText("Invented proposal of invented-row.")).toBeVisible();
    expect(existsSync(path.join(repo, "invented-row.decided"))).toBe(false);
    await page.getByTestId(`inbox-sw-approve-${row}`).click();
    await expect(page.getByTestId(`inbox-row-title-${row}`)).toHaveCount(0, { timeout: 30_000 });
    expect(decided("invented-row")).toEqual({ id: "invented-row", delta_digest: "d1", confirmation: true, confirmation_fingerprint: "f-invented-row" });

    const stopped = `swq:${projectId}:stop:invented-resume`;
    await page.getByTestId(`inbox-row-title-${stopped}`).hover();
    await page.getByTestId(`inbox-row-resume-${stopped}`).click();
    await expect(page.getByTestId(`inbox-row-title-${stopped}`)).toHaveCount(0, { timeout: 30_000 });
    expect(existsSync(path.join(repo, "invented-resume.decided"))).toBe(true);
    await expect.poll(() => existsSync(path.join(repo, "invented-resume.looped")), { timeout: 30_000 }).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    const menu = `swq:${projectId}:change:invented-menu`;
    await page.getByTestId(`inbox-row-${menu}-more`).click();
    await page.getByTestId(`inbox-row-${menu}-menu-review`).click();
    await expect(page.getByText("Invented proposal of invented-menu.")).toBeVisible();
    await page.getByTestId(`inbox-sw-approve-${menu}`).click();
    await expect(page.getByTestId(`inbox-row-title-${menu}`)).toHaveCount(0, { timeout: 30_000 });
    expect(decided("invented-menu")).toMatchObject({ confirmation_fingerprint: "f-invented-menu" });
  });

  // @covers FR-01.59
  test("lists and opens the documents of a 2.0 project in the Ship's Log", async ({ page, request }) => {
    const catalogue = { schema_version: 1, unavailable: [{ id: "capability:CAP-02", reason: "x" }], documents: [
      { id: "capability:CAP-01", group: "requirements", label: "Invented capability", date: "2026-12-01" },
      { id: "change:an-invented-change", group: "changes", label: "an-invented-change", date: "2026-12-02" },
      { id: "decisions", group: "decisions", label: "Decisions in force", date: "2026-12-02" },
      { id: "matrix", group: "compliance", label: "Traceability matrix", date: "2026-12-02" },
    ] };
    const grade = { gradeable: true, grade: "B", score: 85, verdict: "Controlled, minor gaps.", reasons: [],
      dimensions: [{ id: "test_health", name: "Test health", score: 1, reason: "3 of 3 tests passed." },
        { id: "security", name: "Security", score: null, reason: "Not measured." }] };
    writeFileSync(path.join(repo, "sw.py"), [
      "import sys",
      `if "--documents" in sys.argv: print(${JSON.stringify(JSON.stringify(catalogue))})`,
      `elif sys.argv[1] == "grade": print(${JSON.stringify(JSON.stringify(grade))})`,
      `elif "--document=capability:CAP-02" in sys.argv:`,
      `    print('{"step": "stop", "reason": "Invented reason for the gap"}'); sys.exit(2)`,
      'elif sys.argv[1] == "show": print("# Invented document text\\n\\nSee [the readme](README.md).")',
      `else: print(${JSON.stringify(JSON.stringify({ schema_version: 1, changes: [] }))})`,
      "",
    ].join("\n"));
    mkdirSync(path.join(repo, ".shipwright", "compliance"), { recursive: true });
    writeFileSync(path.join(repo, ".shipwright", "compliance", "sbom.md"), "# Old inventory\n");
    await page.goto(`/projects/${projectId}/log`);
    await expect(page.getByText("SBOM")).toBeVisible();

    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    await page.reload();
    await expect(page.getByText("Invented capability")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Decisions in force")).toBeVisible();
    await expect(page.getByText("Traceability matrix")).toBeVisible();
    await expect(page.getByText("SBOM")).toHaveCount(0);
    await page.getByTestId("shipslog-specs-tab-iterate").click();
    await expect(page.getByText("an-invented-change")).toBeVisible();
    await page.getByTestId("shipslog-specs-tab-requirements").click();
    await expect(page.getByTestId("captains-drawer")).toHaveAttribute("data-graded", "true");
    await expect(page.getByTestId("captains-drawer-eyebrow")).toContainText("why B · 85/100");
    await expect(page.getByTestId("captains-drawer-sub-security")).toContainText("Unknown");
    await expect(page.getByTestId("captains-drawer-sub-security").locator("i")).toHaveAttribute("style", /width: 0/);
    await page.getByTestId("shipslog-promptbox-input").fill("An invented change");
    await expect(page.getByTestId("shipslog-promptbox-plan")).toBeDisabled();
    await page.getByTestId("shipslog-promptbox-input").press("Enter");
    await expect(page.getByTestId("shipslog-plan-card")).toHaveCount(0);
    await expect(page.getByTestId("shipslog-logbook-empty")).toHaveText("No runs yet.");
    await page.screenshot({ path: "../.shipwright/runtime/log-2.png" });
    await page.getByText("Invented capability").click();
    await expect(page.getByTestId("smart-viewer-modal").getByRole("heading", { name: "Invented document text" })).toBeVisible();
    await expect(page.getByTestId("smart-viewer-modal").getByRole("button", { name: /edit/i })).toHaveCount(0);
    await expect(page.getByTestId("smart-viewer-modal-path")).toHaveText("Invented capability");
    // A relative link stays in the document: no project file is read, nothing becomes editable.
    writeFileSync(path.join(repo, "README.md"), "# A project file\n");
    await page.getByTestId("smart-viewer-modal").getByRole("link", { name: "the readme" }).click();
    await expect(page.getByTestId("smart-viewer-modal").getByRole("heading", { name: "Invented document text" })).toBeVisible();
    await expect(page.getByTestId("smart-viewer-modal").getByRole("button", { name: /edit/i })).toHaveCount(0);
    await expect(page).toHaveURL(/\/log$/);
    await page.screenshot({ path: "../.shipwright/runtime/log-2-document.png" });
    await page.getByTestId("smart-viewer-modal-close").click();
    await page.getByText("CAP-02", { exact: true }).click();
    await expect(page.getByTestId("smart-viewer-error")).toContainText("Invented reason for the gap");
  });

  // @covers FR-01.66
  test("opens a 2.0 change card as a read-only task page", async ({ page, request }) => {
    writeStatus([], [{ id: "invented-change", intent: "Invented intent", next_step: "plan", reason: null, stop: null, open_decisions: null, delivery: null, unavailable: null }]);
    const one = {
      schema_version: 1, id: "invented-change", intent: "Invented intent", next_step: "plan",
      steps: [{ time: "2026-01-01T10:00:00Z", step: "start", result: "created" }, { time: "2026-01-01T10:01:00Z", step: "review-plan", result: "recorded" }],
      reviews: [{ step: "review-plan", verdict: "approved", findings: [{ blocking: false, text: "Invented note" }], reviewer_model: "model-x" }],
      question: { question: "Keep the invented limit?" },
    };
    const catalogue = { schema_version: 1, documents: [{ id: "change:invented-change", group: "changes", label: "invented-change" }] };
    writeFileSync(path.join(repo, "sw.py"), [
      "import sys",
      `if sys.argv[1] == "status" and len(sys.argv) > 3: print(${JSON.stringify(JSON.stringify(one))})`,
      `elif sys.argv[1] == "status": print(${JSON.stringify(JSON.stringify({ schema_version: 1, changes: [{ id: "invented-change", intent: "Invented intent", next_step: "plan", delivery: null }] }))})`,
      `elif sys.argv[1] == "show" and sys.argv[2] == "--documents": print(${JSON.stringify(JSON.stringify(catalogue))})`,
      `else: print("## Invented why")`,
      "",
    ].join("\n"));
    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    await page.goto(`/?projectId=${projectId}`);
    await page.getByTestId(`task-card-link-sw:${projectId}:invented-change`).click({ timeout: 30_000 });
    await expect(page.getByTestId("task-detail-page")).toBeVisible();
    await expect(page.getByTestId("mission-summary")).toHaveText("Invented intent", { timeout: 30_000 });
    await expect(page.getByTestId("mission-activity-feed")).toContainText("Start: created");
    await expect(page.getByTestId("mission-tab-files")).toHaveCount(0);
    await expect(page.getByTestId("chat-composer")).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "Session info" }).getByText("Folders", { exact: true })).toHaveCount(0);
    await expect(page.getByTestId("mission-activity-feed")).toContainText("Open question: Keep the invented limit?");
    const rail = page.getByTestId("record-rail");
    await rail.getByText("Review", { exact: true }).click();
    await expect(page.getByTestId("artifact-review-row")).toContainText("Plan review");
    await page.getByTestId("artifact-link-spec").click({ timeout: 30_000 });
    await expect(page.getByText("Invented why")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload(); // as a phone opens it: no document left open in the Viewer
    await expect(page.getByTestId("phone-task-tabs")).toBeVisible();
    await expect(page.getByTestId("pane-tab-terminal")).toHaveCount(0);
    await page.getByTestId("pane-tab-info").click();
    await expect(page.getByTestId("mission-summary")).toHaveText("Invented intent");
    const refused = await request.post(`/api/external/tasks/sw:${projectId}:invented-change/launch`, { data: {} });
    expect(refused.status()).toBe(409);
  });

  test("answers the open question of a 2.0 change in the chat frame of its task page", async ({ page, request }) => {
    const asks = { id: "invented-answer", question: "Which invented way?", type: "engineering", affected: ["FR-01.01"] };
    const change = { id: "invented-change", intent: "Invented intent", next_step: "stop", client: "codex",
      question: { question: asks.question, answer_kind: "decision", decision: asks, unavailable: null } };
    writeFileSync(path.join(repo, "sw.py"), [
      "import json, os, sys",
      `change = json.loads(${JSON.stringify(JSON.stringify(change))})`,
      "if sys.argv[1] == 'decide': open('decided', 'w').write(sys.stdin.read())",
      "elif sys.argv[1] == 'resume': pass",
      "elif sys.argv[1] == 'turn-output': print(json.dumps(dict(gap=False, entries=[] if sys.argv[-1] != '0' else [dict(number=1, step='clarify', client='codex', kind='message', text='An invented reply.')])))",
      "elif sys.argv[1] == 'status':",
      "    if os.path.exists('decided'): change.pop('question')",
      "    print(json.dumps(dict(change, schema_version=1) if len(sys.argv) > 3 else dict(schema_version=1, changes=[change])))",
      "else: print(json.dumps(dict(gradeable=False)))",
      "",
    ].join("\n"));
    execFileSync("git", ["init", "-q"], { cwd: repo });
    const settings = (await (await request.get("/api/settings")).json()) as { data: { taskView?: string } };
    await request.put("/api/settings", { data: { taskView: "chat" } });
    try {
      await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
      await page.goto(`/tasks/${encodeURIComponent(`sw:${projectId}:invented-change`)}`);
      const card = page.getByTestId("chat-question-card");
      await expect(card).toContainText("Which invented way?", { timeout: 30_000 });
      await expect(card).toContainText("Codex asks");
      await expect(page.getByTestId("chat-composer")).toHaveCount(0);
      await expect(page.getByTestId("chat-pane")).toContainText("An invented reply.", { timeout: 30_000 });
      await page.screenshot({ path: "../.shipwright/runtime/chat-2-question.png" });
      await page.getByTestId(`inbox-sw-answer-input-swq:${projectId}:stop:invented-change`).fill("The left way.");
      await page.getByTestId(`inbox-sw-send-swq:${projectId}:stop:invented-change`).click();
      await expect(card).toHaveCount(0, { timeout: 30_000 });
      expect(JSON.parse(readFileSync(path.join(repo, "decided"), "utf8"))).toEqual({ ...asks, answer: "The left way." });
    } finally {
      await request.put("/api/settings", { data: { taskView: settings.data.taskView ?? "terminal" } });
    }
  });
});
