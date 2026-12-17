/*
 * leadwright-cli-client.contract.test.ts — pins the Leadwright CLI contract
 * this server is built for (assistant-sessions WU B2, brief 5b: "a versioned
 * contract ... pinned by a contract test in each repo").
 *
 * The vendored copy `vendor/leadwright/leadwright-cli-contract.json` is
 * Leadwright's `schemas/leadwright-cli-contract.json` (origin/main), taken
 * with `git show`. Two checks make a Leadwright contract change fail here:
 *   1. the client's pinned version, exit codes and invocation must match the
 *      vendored copy (always runs, CI included);
 *   2. with SHIPWRIGHT_LEADWRIGHT_CHECKOUT set, the checkout's own contract
 *      version must equal the pinned one (and `types/leadwright-schema-drift`
 *      compares the whole vendored file to the checkout's).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { LEADWRIGHT_CLI_CONTRACT_VERSION, LEADWRIGHT_CLI_EXIT_CODES, LEADWRIGHT_SECRETS_CONTRACT_VERSION, expectedCommand } from "./leadwright-cli-client.js";

const VENDORED = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "vendor", "leadwright", "leadwright-cli-contract.json");

interface CliContract {
  contractVersion: number;
  invocation: string[];
  exitCodes: Record<string, number>;
  commands: Record<string, string>;
  reply: { anyOf: Array<{ properties?: { contractVersion?: { const?: number } } }> };
}

const contract = JSON.parse(readFileSync(VENDORED, "utf8")) as CliContract;

describe("Leadwright CLI contract — pinned (WU B2)", () => {
  // @covers FR-01.71
  it("the vendored contract's version is the one this client is built for", () => {
    expect(contract.contractVersion).toBe(LEADWRIGHT_CLI_CONTRACT_VERSION);
  });

  // @covers FR-01.70
  it("the vendored secrets contract's version is the one the operator-secret reader follows", () => {
    const secrets = JSON.parse(readFileSync(path.join(path.dirname(VENDORED), "secrets-contract.json"), "utf8")) as { contractVersion: number };
    expect(secrets.contractVersion).toBe(LEADWRIGHT_SECRETS_CONTRACT_VERSION);
  });

  // @covers FR-01.10
  it("the task-launch-spec reply documents the optional mcpConfigPath (a string, not required, named once as a reply property), without a version bump", () => {
    const arm = contract.reply.anyOf.find((a) => (a.properties as { command?: { const?: string } } | undefined)?.command?.const === "task-launch-spec") as
      | { properties: Record<string, unknown>; required: string[] }
      | undefined;
    expect(arm?.properties.mcpConfigPath).toEqual({ type: "string" });
    expect(arm?.required).not.toContain("mcpConfigPath");
    const text = contract.commands["task-launch-spec <taskId> --webui-checkout <folder>"] ?? "";
    expect(text).toMatch(/mcpConfigPath/);
    expect(text).toMatch(/--mcp-config <path>/);
    const versionRule = contract.evolution.find((rule) => rule.startsWith("contractVersion is bumped")) ?? "";
    expect(versionRule).toMatch(/mcpConfigPath/);
    expect(versionRule).toMatch(/the version stays 2/);
    expect(JSON.stringify(arm?.properties).match(/"mcpConfigPath"/g)).toHaveLength(1);
    expect(contract.contractVersion).toBe(LEADWRIGHT_CLI_CONTRACT_VERSION);
  });

  // @covers FR-01.71
  it("every reply shape in the vendored contract carries that same version", () => {
    const versions = new Set(contract.reply.anyOf.map((arm) => arm.properties?.contractVersion?.const));
    expect([...versions]).toEqual([LEADWRIGHT_CLI_CONTRACT_VERSION]);
  });

  // @covers FR-01.71
  it("the client's exit-code table is exactly the documented one", () => {
    expect(LEADWRIGHT_CLI_EXIT_CODES).toEqual(contract.exitCodes);
  });

  // @covers FR-01.70
  it("the invocation the client uses is the documented one: node <checkout>/bin/leadwright.mjs, stdin framing for the secret", () => {
    const text = contract.invocation.join("\n");
    expect(text).toContain("node <checkout>/bin/leadwright.mjs <command>");
    expect(text).toContain("windowsHide");
    expect(text).toContain("operatorSecret");
    expect(text).toContain("Never pass the secret on the command line or in an environment variable");
    expect(Object.keys(contract.commands)).toContain("contract");
  });

  // @covers FR-01.71
  it("the wizard's commands exist in the vendored contract, and the client expects the reply's own command name (WU 9A)", () => {
    const commands = Object.keys(contract.commands);
    for (const usage of ["state create <id> --stdin", "wake options --new", "skill check <id|folder>", "skill check-task create <assistant|skill> [--control on]", "skill check-task result <taskId>"]) {
      expect(commands).toContain(usage);
    }
    const replyCommands = new Set(contract.reply.anyOf.map((arm) => (arm.properties as { command?: { const?: string } } | undefined)?.command?.const));
    const calls: string[][] = [
      ["state", "create", "planner"],
      ["wake", "options", "--new"],
      ["skill", "check", "planner"],
      ["skill", "check-task", "create", "content-planner"],
      ["skill", "check-task", "result", "0b3c9a8e-0000-4000-8000-000000000000"],
    ];
    for (const args of calls) expect(replyCommands).toContain(expectedCommand(args));
  });

  // @covers FR-01.85
  it.each([
    ["session message-list --stdin", ["session", "message-list"]],
    ["session message-review <id> --stdin", ["session", "message-review", "proposal"]],
    ["session message-connect <assistant> --stdin", ["session", "message-connect", "planner"]],
    ["session message-automation <assistant> --stdin", ["session", "message-automation", "planner"]],
    ["setup message-hooks --stdin", ["setup", "message-hooks"]],
  ] as const)("recognizes the actual success envelope for %s", (usage, args) => {
    expect(Object.keys(contract.commands)).toContain(usage);
    const name = expectedCommand([...args]);
    expect(name).toBe(args.slice(0, 2).join(" "));
    expect(contract.reply.anyOf).toContainEqual(expect.objectContaining({
      properties: expect.objectContaining({ command: expect.objectContaining({ const: name }) }),
    }));
  });

  const checkout = process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
  const checkoutContract = checkout ? path.join(checkout, "schemas", "leadwright-cli-contract.json") : undefined;
  it.skipIf(!checkoutContract || !existsSync(checkoutContract))(
    "the configured Leadwright checkout speaks the pinned contract version (set SHIPWRIGHT_LEADWRIGHT_CHECKOUT to run)",
    () => {
      const live = JSON.parse(readFileSync(checkoutContract as string, "utf8")) as CliContract;
      expect(live.contractVersion).toBe(LEADWRIGHT_CLI_CONTRACT_VERSION);
    },
  );
});
