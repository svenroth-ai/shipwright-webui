/*
 * 138-sw-stop-follows.spec.ts — the page of a Shipwright 2.0 change keeps up with its run (FR-01.86). Real browser,
 * server and turn port; a stub `sw.py` whose loop hands one step to the scripted stand-in client, and that takes a few
 * seconds to record the stop and end its run. Measured: press of Stop to the button's answer, and the recorded stop to
 * the offered Resume. The margins are for a loaded machine; without following the run the second one is about 30 s.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";

const SESSION = "5f0d6c1e-2222-4333-8444-955556666888";
const serverBase = () => `http://127.0.0.1:${process.env.PORT ?? "3847"}`;

const STUB = `import json, os, subprocess, sys, time
from datetime import datetime, timezone
ROOT = ROOT_PATH
STATE = os.path.join(ROOT, "state.json")
STOP = os.path.join(ROOT, "stop-flag")

def load():
    for _ in range(50):
        try:
            with open(STATE, encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            time.sleep(0.02)
    raise SystemExit("no state")

def save(change):
    with open(STATE + ".new", "w", encoding="utf-8") as f:
        json.dump(change, f)
    for _ in range(50):
        try:
            os.replace(STATE + ".new", STATE)
            return
        except OSError:
            time.sleep(0.02)

def update(**over):
    change = load()
    change.update(over)
    save(change)

def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

args = sys.argv[1:]
if args[0] == "status":
    time.sleep(0.3)
    change = load()
    if args[1] != "--json":
        print(json.dumps(dict(change, schema_version=1)))
    else:
        print(json.dumps({"schema_version": 1, "changes": [change], "campaigns": [], "capabilities": ["runner-stop-now"]}))
elif args[0] == "turn-output":
    print(json.dumps({"entries": []}))
elif args[0] == "message":
    text = sys.stdin.read()
    waiting = load().get("waiting_messages", [])
    update(waiting_messages=waiting + [{"message_id": args[args.index("--id") + 1], "time": now(), "available": True, "text": text}])
    print("{}")
elif args[0] == "stop":
    open(STOP, "w").close()
    print(json.dumps({"step": "stop-requested", "reason": "The stop takes effect after the current step."}))
elif args[0] == "resume":
    update(next_step="implement", stop=None, reason=None, question=None)
    print("{}")
elif args[0] == "loop":
    if os.path.exists(STOP):
        os.remove(STOP)
    update(run_active=True)
    runner = json.loads(os.environ["SHIPWRIGHT_TURN_RUNNER"])
    step = subprocess.Popen(runner, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
    step.stdin.write(json.dumps({"type": "request", "client": "claude", "folder": os.getcwd(), "session": "SESSION_ID",
        "prompt": "hold", "permissions": {"tools": "Read", "allowed": ["Read"], "denied": ["Write"]}, "deadline_seconds": 120}) + "\\n")
    step.stdin.flush()
    for line in step.stdout:
        event = json.loads(line)
        if event["type"] == "started":
            update(steps=load()["steps"] + [{"time": now(), "step": "implement", "result": "runner-started"}])
        if event["type"] == "outcome":
            break
    step.wait()
    if os.path.exists(STOP):
        reason = "Stopped by the operator in the WebUI"
        update(next_step="stop", reason=reason, stop=reason,
            question={"question": reason, "stop": "**Stopped:** " + reason, "answer_kind": "resume"})
        with open(os.path.join(ROOT, "stopped-at"), "w") as f:
            f.write(str(int(time.time() * 1000)))
        time.sleep(2.5)
    update(run_active=False)
else:
    print("{}")
`;

test.describe("The page of a 2.0 change follows its run", () => {
  let repo = "";
  let projectId = "";

  test.beforeEach(async ({ request }) => {
    repo = await makeTaskCwd("iterate-e2e-sw-follow-");
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid", ...args], { cwd: repo });
    const worktree = path.join(repo, ".wt");
    const stopped = "Stopped by the operator in the WebUI";
    await fs.writeFile(path.join(repo, "sw.py"), STUB.replace("ROOT_PATH", JSON.stringify(repo)).replace("SESSION_ID", SESSION));
    await fs.writeFile(path.join(repo, ".gitignore"), "state.json*\nstop-flag\nstopped-at\n.wt/\n");
    await fs.writeFile(path.join(repo, "state.json"), JSON.stringify({
      id: "one", title: "Invented change", intent: "Invented intent", next_step: "stop", reason: stopped, stop: stopped, open_decisions: [],
      question: { question: stopped, stop: `**Stopped:** ${stopped}`, answer_kind: "resume" }, client: "claude", session_id: SESSION, worktree,
      run_active: false, steps: [], reviews: [], waiting_messages: [], delivery: { status: "not delivered" }, unavailable: null,
    }));
    git("init", "-b", "main");
    git("add", "sw.py", ".gitignore");
    git("commit", "-m", "stub");
    git("worktree", "add", ".wt", "-b", "change/one");
    const res = await request.post("/api/projects", { data: { name: "Follow Repo", path: repo, profile: "custom" } });
    projectId = ((await res.json()) as { data: { id: string } }).data.id;
    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    await request.put("/api/settings", { data: { taskView: "chat" } });
  });

  test.afterEach(async ({ request }) => {
    await request.put("/api/settings", { data: { taskView: "terminal" } });
    if (projectId) await request.delete(`/api/projects/${projectId}`);
    projectId = "";
    await cleanupCwd(repo).catch(() => undefined);
  });

  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    // @covers FR-01.86
    test(`Stop answers at once and Resume follows the recorded stop at ${width} px`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height });
      await page.goto(`${serverBase()}/tasks/${encodeURIComponent(`sw:${projectId}:one`)}`);
      const resume = page.getByTestId("cta-sw-resume");
      // Stop is taken only once the request that continued the change has answered.
      const continued = page.waitForResponse((r) => r.url().endsWith("/continue") && r.request().method() === "POST", { timeout: 60_000 });
      await resume.click({ timeout: 30_000 });
      expect((await continued).ok()).toBe(true);
      const stop = page.getByTestId("chat-stop");
      await expect(stop).toBeVisible({ timeout: 30_000 });
      // The step has started for the core too: only then can it be ended at once.
      await expect.poll(async () => (await fs.readFile(path.join(repo, "state.json"), "utf-8")).includes("runner-started"), { timeout: 30_000 }).toBe(true);
      await page.getByTestId("chat-input").fill("Also mention the port.");
      await page.getByTestId("chat-send").click();
      await expect(page.getByTestId("chat-queued")).toHaveText("Waiting for the next step", { timeout: 20_000 });

      // The page shows the run: the Resume that started it is gone.
      await expect(resume).toHaveCount(0, { timeout: 60_000 });

      // The message is still being handed to `sw` for a moment, and a Stop pressed during that is refused.
      await page.waitForTimeout(3_000);

      await page.evaluate(() => {
        const w = window as unknown as { pressed?: number; answered?: number };
        window.addEventListener("pointerdown", () => { w.pressed = performance.now(); }, { capture: true, once: true });
        new MutationObserver((_, observer) => {
          if (!document.querySelector('[data-testid="chat-stop"][aria-busy="true"]')) return;
          w.answered = performance.now();
          observer.disconnect();
        }).observe(document.body, { subtree: true, childList: true, attributes: true });
      });
      await stop.click();
      const pressedAt = Date.now();
      await expect(page.getByTestId("task-detail-stop-requested")).toHaveText("Stopping the running step.", { timeout: 15_000 });
      const saidAfter = Date.now() - pressedAt;
      await page.screenshot({ path: `../.shipwright/runtime/sw-follow-stopping-${width}.png` });
      await expect(resume).toBeVisible({ timeout: 45_000 });
      const offered = Date.now();
      const recorded = Number(await fs.readFile(path.join(repo, "stopped-at"), "utf-8"));
      const reaction = await page.evaluate(() => {
        const w = window as unknown as { pressed: number; answered: number };
        return w.answered - w.pressed;
      });
      console.log(`[sw-follow ${width}] press to pending button ${Math.round(reaction)} ms, press to stopping line ${saidAfter} ms, stop recorded to Resume ${offered - recorded} ms`);
      expect(reaction).toBeLessThan(1_000);
      expect(offered - recorded).toBeLessThan(10_000);
      await expect(page.getByTestId("task-detail-stop-requested")).toHaveCount(0);
      await page.screenshot({ path: `../.shipwright/runtime/sw-follow-stopped-${width}.png` });
      await expect(page.getByTestId("chat-queued")).toHaveText("Stopped. Handed over when the change continues", { timeout: 20_000 });
      await page.getByTestId("chat-queued").scrollIntoViewIfNeeded();
      await page.screenshot({ path: `../.shipwright/runtime/sw-follow-waiting-${width}.png` });
    });
  }
});
