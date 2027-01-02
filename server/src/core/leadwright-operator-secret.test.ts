/*
 * leadwright-operator-secret.test.ts — Leadwright's secrets-contract peer
 * discovery and value rules (assistant-sessions WU B2). Every case runs in a
 * temp folder through injected env/home; nothing touches ~/.claude/leads or
 * ~/.leadwright-secrets.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readOperatorSecret, resolveSecretsDir } from "./leadwright-operator-secret.js";

const SECRET = "Zz09_-".repeat(7) + "q";

let home: string;
beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "wu-b2-secrets-"));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

function writeSecret(dir: string, content: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "operator.secret"), content, "utf8");
}

describe("resolveSecretsDir — the contract's discovery order", () => {
  // @covers FR-01.70
  it("no config anywhere: <home>/.leadwright-secrets", () => {
    expect(resolveSecretsDir({ env: {}, homedir: () => home })).toEqual({ ok: true, dir: path.join(home, ".leadwright-secrets") });
  });

  // @covers FR-01.70
  it("<leadsRoot>/daemon-config.json with secretsDir wins over the default; conflicting roots are refused", () => {
    const leads = path.join(home, "leads");
    const other = path.join(home, "other-leads");
    const dir = path.join(home, "vault");
    mkdirSync(leads, { recursive: true });
    writeFileSync(path.join(leads, "daemon-config.json"), JSON.stringify({ secretsDir: dir }), "utf8");
    expect(resolveSecretsDir({ env: { LEADWRIGHT_LEADS_ROOT: leads, SHIPWRIGHT_LEADS_ROOT: leads }, homedir: () => home })).toEqual({ ok: true, dir });
    expect(resolveSecretsDir({ env: { LEADWRIGHT_LEADS_ROOT: leads, SHIPWRIGHT_LEADS_ROOT: other }, homedir: () => home })).toMatchObject({ ok: false, reason: "config_unreadable" });
  });

  // @covers FR-01.70
  it("LEADWRIGHT_DAEMON_CONFIG names the config; a config without secretsDir means the default", () => {
    const cfg = path.join(home, "cfg.json");
    writeFileSync(cfg, JSON.stringify({ leadsRoot: home }), "utf8");
    expect(resolveSecretsDir({ env: { LEADWRIGHT_DAEMON_CONFIG: cfg }, homedir: () => home })).toEqual({
      ok: true,
      dir: path.join(home, ".leadwright-secrets"),
    });
  });

  // @covers FR-01.70
  it("a config that cannot be parsed denies; it never falls back to the default folder", () => {
    const cfg = path.join(home, "cfg.json");
    writeFileSync(cfg, "{not json", "utf8");
    writeSecret(path.join(home, ".leadwright-secrets"), SECRET);
    expect(readOperatorSecret({ env: { LEADWRIGHT_DAEMON_CONFIG: cfg }, homedir: () => home })).toMatchObject({ ok: false, reason: "config_unreadable" });
  });

  // @covers FR-01.70
  it("a relative secretsDir denies", () => {
    const cfg = path.join(home, "cfg.json");
    writeFileSync(cfg, JSON.stringify({ secretsDir: "relative/dir" }), "utf8");
    expect(resolveSecretsDir({ env: { LEADWRIGHT_DAEMON_CONFIG: cfg }, homedir: () => home })).toMatchObject({ ok: false, reason: "secrets_dir_invalid" });
  });
});

describe("readOperatorSecret — the value rules", () => {
  const deps = () => ({ env: {}, homedir: () => home });

  // @covers FR-01.70
  it.each([`${SECRET}`, `${SECRET}\n`, `${SECRET}\r\n`])("reads a 43-character base64url value with at most one line ending", (content) => {
    writeSecret(path.join(home, ".leadwright-secrets"), content);
    expect(readOperatorSecret(deps())).toEqual({ ok: true, secret: SECRET });
  });

  // @covers FR-01.70
  it.each([`${SECRET}\n\n`, `${SECRET} `, SECRET.slice(1), `${SECRET.slice(1)}=`, ""])("refuses any other content as malformed: %j", (content) => {
    writeSecret(path.join(home, ".leadwright-secrets"), content);
    expect(readOperatorSecret(deps())).toMatchObject({ ok: false, reason: "malformed" });
  });

  // @covers FR-01.70
  it("a missing file denies as not set up", () => {
    expect(readOperatorSecret(deps())).toMatchObject({ ok: false, reason: "missing" });
  });

  // @covers FR-01.70
  it("a permission error is a permission refusal naming the file and the account, never 'missing'", () => {
    const denied = (() => {
      throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    }) as never;
    const result = readOperatorSecret({ ...deps(), readFileSync: denied, username: () => "operator-account" });
    expect(result).toMatchObject({ ok: false, reason: "permission" });
    expect((result as { message: string }).message).toContain("operator.secret");
    expect((result as { message: string }).message).toContain("operator-account");
  });

  // @covers FR-01.70
  it("is never cached: a rotation is seen on the very next read", () => {
    const dir = path.join(home, ".leadwright-secrets");
    writeSecret(dir, SECRET);
    expect(readOperatorSecret(deps())).toEqual({ ok: true, secret: SECRET });
    const rotated = "R".repeat(43);
    writeSecret(dir, rotated);
    expect(readOperatorSecret(deps())).toEqual({ ok: true, secret: rotated });
  });
});
