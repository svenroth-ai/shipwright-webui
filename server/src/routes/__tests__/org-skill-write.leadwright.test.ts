/*
 * org-skill-write.leadwright.test.ts — reading and saving a SKILL.md against the
 * REAL Leadwright CLI, checked on the bytes on disk (FR-01.81). Runs only with
 * SHIPWRIGHT_LEADWRIGHT_CHECKOUT set to a Leadwright checkout that has
 * `skill write` (f67d6d6 or later, dependencies installed); skipped in CI.
 * Everything lives in one temp folder: leads folder, daemon config, secrets
 * and the one skill root. Nothing under the real home is read or written.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { registerSkillWriteRoute } from "../org-skill-write.js";
import { registerAssistantPageRoutes } from "../org-assistant.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

const checkout = process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
const cli = checkout ? path.join(checkout, "bin", "leadwright.mjs") : undefined;
const live = cli !== undefined && existsSync(cli);

const H = { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test" };

const LF = [
  "---",
  "name: planner",
  "description: Plans.",
  "---",
  "",
  "<!-- keep -->",
  "<instructions>",
  "| a    | b |",
  "|------|---|",
  "```bash",
  "echo hi",
  "```",
  "1. one",
  "   * sub",
  "</instructions>",
  "Umlauts äöü and trailing spaces  ",
  "",
].join("\n");
const SAMPLES: Record<string, string> = {
  lf: LF,
  crlf: LF.replace(/\n/g, "\r\n"),
  bomCrlf: `﻿${LF.replace(/\n/g, "\r\n")}`,
  mixed: LF.replace("<!-- keep -->\n", "<!-- keep -->\r\n"),
  noTrailingNewline: LF.replace(/\n$/, ""),
};

let base: string;
let root: string;
let skillMd: string;
let savedLeadsRoot: string | undefined;

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), "skill-write-lw-"));
  root = path.join(base, "leads");
  skillMd = path.join(base, "skills", "planner", "SKILL.md");
  savedLeadsRoot = process.env.LEADWRIGHT_LEADS_ROOT;
});
afterEach(() => {
  if (savedLeadsRoot === undefined) delete process.env.LEADWRIGHT_LEADS_ROOT;
  else process.env.LEADWRIGHT_LEADS_ROOT = savedLeadsRoot;
  rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function setUp(content: string): Hono {
  mkdirSync(path.dirname(skillMd), { recursive: true });
  writeFileSync(skillMd, content, "utf8");
  writeLeadwrightState(root, leadwrightStateDoc({ planner: makeAssistant("planner") }));
  const cfg = path.join(root, "daemon-config.json");
  writeFileSync(cfg, JSON.stringify({ leadsRoot: root, webuiBaseUrl: "http://127.0.0.1:9", secretsDir: path.join(base, "secrets"), skillRoots: [path.join(base, "skills")] }));
  execFileSync(process.execPath, [cli as string, "secrets", "init", "--config", cfg], {
    env: { ...process.env, LEADWRIGHT_LEADS_ROOT: root, LEADWRIGHT_DAEMON_CONFIG: cfg },
    windowsHide: true,
  });
  process.env.LEADWRIGHT_LEADS_ROOT = root;
  const app = new Hono();
  registerAssistantPageRoutes(app, { leadsRoot: root, leadwrightCheckoutRoot: checkout });
  registerSkillWriteRoute(app, {
    leadsRoot: root,
    honoHost: "127.0.0.1",
    leadwrightCheckoutRoot: checkout,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
  });
  return app;
}

async function show(app: Hono): Promise<{ skill: string; text: string; hash: string }> {
  const res = await app.request("/api/org/leads/planner/skill", { headers: { "sec-fetch-site": "same-origin" } });
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()) as { skill: string; text: string; hash: string };
}
const save = (app: Hono, body: unknown) => app.request("/api/org/leads/planner/skill/write", { method: "POST", headers: H, body: JSON.stringify(body) });

describe.skipIf(!live)("SKILL.md read and save against the real Leadwright CLI (set SHIPWRIGHT_LEADWRIGHT_CHECKOUT to run)", () => {
  // @covers FR-01.81
  it.each(Object.entries(SAMPLES))("%s: saving back what was read changes no byte", async (_name, content) => {
    const app = setUp(content);
    const before = readFileSync(skillMd);
    const loaded = await show(app);
    expect(loaded.text).toBe(content);
    const res = await save(app, { skill: loaded.skill, hash: loaded.hash, text: loaded.text });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toMatchObject({ changed: false, hash: loaded.hash });
    expect(readFileSync(skillMd).equals(before)).toBe(true);
  }, 90_000);

  // @covers FR-01.81
  it.each(Object.entries(SAMPLES))("%s: a one-line edit changes exactly those bytes", async (_name, content) => {
    const app = setUp(content);
    const loaded = await show(app);
    const text = loaded.text.replace("echo hi", "echo bye");
    const res = await save(app, { skill: loaded.skill, hash: loaded.hash, text });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toMatchObject({ changed: true, check: { ran: false, reason: "skill-check-root-unset" } });
    expect(readFileSync(skillMd).equals(Buffer.from(content.replace("echo hi", "echo bye"), "utf8"))).toBe(true);
  }, 90_000);

  // @covers FR-01.81
  it("a file changed underneath is 412 with the current text; an invalid header is 422 with the line; nothing is written", async () => {
    const app = setUp(LF);
    const loaded = await show(app);
    const other = LF.replace("echo hi", "echo other");
    writeFileSync(skillMd, other, "utf8");
    const conflict = await save(app, { skill: loaded.skill, hash: loaded.hash, text: LF.replace("echo hi", "echo mine") });
    expect(conflict.status).toBe(412);
    const body = (await conflict.json()) as { current: { hash: string; text: string } };
    expect(body.current.text).toBe(other);
    const bad = await save(app, { skill: loaded.skill, hash: body.current.hash, text: other.replace("description: Plans.", "description: Plans: weekly") });
    expect(bad.status).toBe(422);
    expect(await bad.json()).toMatchObject({ reason: "skill-frontmatter-invalid", message: expect.stringMatching(/line \d/) });
    expect(readFileSync(skillMd, "utf8")).toBe(other);
  }, 90_000);
});
