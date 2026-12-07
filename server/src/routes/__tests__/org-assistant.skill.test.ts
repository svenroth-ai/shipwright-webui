/*
 * org-assistant.skill.test.ts - skill cases of org-assistant.test (split out to keep each file under 300 lines; pure move).
 */
import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import { refusal } from "../../core/leadwright-cli-client.test-fixtures.js";
import { leadsRoot, write, app, scripted } from "./org-assistant.fixtures.js";


const skillReply = { contractVersion: 2, ok: true, command: "skill show", id: "planner", skill: "planner", skillMdPath: "C:/skills/planner/SKILL.md", text: "# Planner\n\nPlans content." };
const controlReply = (underControl: boolean, changedSinceControl = false) => ({
  contractVersion: 2, ok: true, command: "skill control-status", id: "planner", skill: "planner", skillDir: "C:/skills/planner",
  underControl, changedSinceControl, lines: underControl ? ["holds"] : ["not under control"], durationMs: 40,
});

describe("GET /api/org/leads/:leadId/skill — `leadwright skill show`", () => {
  // @covers FR-01.71
  it("runs `skill show <id>` with the leads folder and returns the text, never the absolute path", async () => {
    write();
    const { runCli, calls } = scripted([{ stdout: skillReply, code: 0 }]);
    const res = await app({ runCli }).request("/api/org/leads/planner/skill");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ skill: "planner", text: "# Planner\n\nPlans content.", hash: null });
    expect(calls[0].args.slice(1)).toEqual(["skill", "show", "planner"]);
    expect((calls[0].options.env as Record<string, string>).LEADWRIGHT_LEADS_ROOT).toBe(leadsRoot);
    expect(calls[0].stdin).toBe("");
  });

  // @covers FR-01.81
  it("passes on the file's hash for the save, and null for anything that is not one", async () => {
    write();
    const hash = "c".repeat(64);
    const { runCli } = scripted([{ stdout: { ...skillReply, hash }, code: 0 }, { stdout: { ...skillReply, hash: "--force" }, code: 0 }]);
    expect(await (await app({ runCli }).request("/api/org/leads/planner/skill")).json()).toMatchObject({ hash });
    expect(await (await app({ runCli }).request("/api/org/leads/planner/skill")).json()).toMatchObject({ hash: null });
  });

  // @covers FR-01.71
  it("maps a refusal by its exit code (not-found 404) and an unset checkout to 503", async () => {
    write();
    const { runCli } = scripted([{ stdout: { ...refusal("not-found"), command: "skill show" }, code: 6 }]);
    expect((await app({ runCli }).request("/api/org/leads/planner/skill")).status).toBe(404);
    const res = await app({ leadwrightCheckoutRoot: undefined }).request("/api/org/leads/planner/skill");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "leadwright_not_configured" });
  });

  // @covers FR-01.71
  it("refuses a reply for another command, another assistant or without the text (502)", async () => {
    write();
    const other = scripted([{ stdout: { ...skillReply, command: "state get" }, code: 0 }]);
    const res = await app({ runCli: other.runCli }).request("/api/org/leads/planner/skill");
    expect(res.status).toBe(502);
    // Since WU 4A1 the CLI client itself refuses a reply naming another command (outcome unknown), before this route's check.
    expect(await res.json()).toMatchObject({ error: "leadwright_transport_failed" });
    const otherId = scripted([{ stdout: { ...skillReply, id: "someone-else" }, code: 0 }]);
    const wrongTarget = await app({ runCli: otherId.runCli }).request("/api/org/leads/planner/skill");
    expect(wrongTarget.status).toBe(502);
    expect(await wrongTarget.json()).toEqual({ error: "leadwright_reply_invalid" });
    const noText = scripted([{ stdout: { ...skillReply, text: 7 }, code: 0 }]);
    expect((await app({ runCli: noText.runCli }).request("/api/org/leads/planner/skill")).status).toBe(502);
    // WU 9B (from the 14B review): a reply for a skill the state file does not name for this assistant is not shown.
    const otherSkill = scripted([{ stdout: { ...skillReply, skill: "someone-elses-skill" }, code: 0 }]);
    const wrongSkill = await app({ runCli: otherSkill.runCli }).request("/api/org/leads/planner/skill");
    expect(wrongSkill.status).toBe(502);
    expect(await wrongSkill.json()).toEqual({ error: "leadwright_reply_invalid" });
  });

  // @covers FR-01.71
  it("keeps a refusal's free text (which can name host paths) out of the browser", async () => {
    write();
    const denied = scripted([{ stdout: { ...refusal("denied"), command: "skill show", error: { code: "denied", message: "C:/skills/planner lies outside C:/roots", reason: "skill-outside-roots" } }, code: 5 }]);
    const res = await app({ runCli: denied.runCli }).request("/api/org/leads/planner/skill");
    expect(res.status).toBe(403);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "denied", reason: "skill-outside-roots" });
    expect(text).not.toContain("C:/");
  });

  // @covers FR-01.71
  it("drops a refusal reason that is not a slug", async () => {
    write();
    const odd = scripted([{ stdout: { ...refusal("denied"), command: "skill show", error: { code: "denied", message: "x", reason: "C:/skills is outside" } }, code: 5 }]);
    const res = await app({ runCli: odd.runCli }).request("/api/org/leads/planner/skill");
    expect(await res.json()).toEqual({ error: "denied" });
  });

  // @covers FR-01.71
  it("refuses a reply that answers for another assistant", async () => {
    write();
    const other = scripted([{ stdout: { ...skillReply, id: "writer" }, code: 0 }]);
    expect((await app({ runCli: other.runCli }).request("/api/org/leads/planner/skill")).status).toBe(502);
  });

  // @covers FR-01.71
  it("never runs the CLI for an id that is not a chart assistant", async () => {
    write();
    const runCli = vi.fn();
    expect((await app({ runCli }).request("/api/org/leads/old/skill")).status).toBe(403);
    expect((await app({ runCli }).request("/api/org/leads/-x/skill")).status).toBe(400);
    expect(runCli).not.toHaveBeenCalled();
  });
});

describe("GET /api/org/leads/:leadId/control-status — `leadwright skill control-status`", () => {
  // @covers FR-01.71
  it("returns underControl and changedSinceControl (never lines or skillDir) for a skill not under control and for one under control", async () => {
    write();
    const off = scripted([{ stdout: controlReply(false), code: 0 }]);
    const res = await app({ runCli: off.runCli }).request("/api/org/leads/planner/control-status");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ underControl: false, changedSinceControl: false });
    expect(off.calls[0].args.slice(1)).toEqual(["skill", "control-status", "planner"]);
    const on = scripted([{ stdout: controlReply(true, true), code: 0 }]);
    expect(await (await app({ runCli: on.runCli }).request("/api/org/leads/planner/control-status")).json()).toEqual({
      underControl: true,
      changedSinceControl: true,
    });
  });

  // @covers FR-01.71
  it("passes a failed check through as 502 with its reason but never its message, and refuses a malformed reply", async () => {
    write();
    const failed = scripted([{ stdout: { ...refusal("failed", { reason: "skill-check-root-unset" }), command: "skill control-status", error: { code: "failed", message: "no skillCheckRoot", reason: "skill-check-root-unset" } }, code: 1 }]);
    const res = await app({ runCli: failed.runCli }).request("/api/org/leads/planner/control-status");
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: "leadwright_failed", reason: "skill-check-root-unset" });
    const bad = scripted([{ stdout: { ...controlReply(false), underControl: "no" }, code: 0 }]);
    expect((await app({ runCli: bad.runCli }).request("/api/org/leads/planner/control-status")).status).toBe(502);
  });
});
