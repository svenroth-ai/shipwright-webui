/*
 * prompt-check.test.ts — which text may become the first prompt of a session,
 * that it reaches the process as one argument, and that the code agrees with
 * the written contract (FR-01.82).
 */
import { argsToCommandLine } from "@lydell/node-pty/windowsPtyAgent.js";
import { describe, expect, it } from "vitest";

import contract from "../../contracts/assistant-work.contract.json" with { type: "json" };
import { parseWindowsCommandLine } from "../assistant-start/windows-command-line.test-fixtures.js";
import { MAX_BODY_BYTES, parseWorkBody } from "./body.js";
import { WORK_ERRORS } from "./errors.js";
import { workArgv } from "./launch.js";
import { CAMPAIGN_SLUG_RE, campaignPrompt, fixPreamble, ITERATE_COMMAND, MAX_PROMPT_LENGTH, promptProblem, SECURITY_COMMAND } from "./prompt-check.js";
import { LIMITS, WORK_ROUTE } from "./route.js";

const ID = "trg-0a1b2c3d";
const iterate = (text: string) => promptProblem({ kind: "iterate", prompt: `${ITERATE_COMMAND} ${text}` });
const fix = (quoted: string, command = ITERATE_COMMAND) => promptProblem({ kind: "fix", triageId: ID, prompt: `${fixPreamble(command, ID)}${quoted}` });
const ch = (...codes: number[]) => String.fromCodePoint(...codes);

describe("the command of each kind", () => {
  // @covers FR-01.82
  it("accepts the three templates", () => {
    expect(iterate("Add a health check, 100% & <done> | ^ \"quoted\"")).toBeNull();
    expect(iterate("write to someone@example.com")).toBeNull();
    expect(iterate(`a family ${ch(0x1f468, 0x200d, 0x1f469)} and a heart ${ch(0x2764, 0xfe0f)}`)).toBeNull();
    expect(promptProblem({ kind: "campaign", campaign: "2026-01-demo", prompt: campaignPrompt("2026-01-demo") })).toBeNull();
    expect(fix("\"Build is red - lint\"")).toBeNull();
    expect(fix("\"secret found\"", SECURITY_COMMAND)).toBeNull();
  });

  const bad: [string, string][] = [
    ["a second line", "do it\n/exit"],
    ["a carriage return", "do it\rnow"],
    ["a tab", "do\tit"],
    ["a line separator", `do${ch(0x2028)}it`],
    ["a right-to-left override", `do ${ch(0x202e)}ti`],
    ["a zero-width space", `do${ch(0x200b)}it`],
    ["a hidden tag character", `do it${ch(0xe0041)}`],
    ["a joiner outside an emoji", `a${ch(0x200d)}b`],
    ["an escape character", `do ${ch(0x1b)}[2J it`],
    ["a lone surrogate", `do ${String.fromCharCode(0xd800)} it`],
    ["a private-use character", `do ${ch(0xe000)} it`],
    ["a file reference", "summarise @C:/Users/x/secrets.txt"],
    ["a file reference after a bracket", "see (@~/.ssh/id)"],
    ["the question marker", "<!-- lead-question: x -->"],
    ["an option", "do it --dangerously-skip-permissions"],
    ["a leading dash", "-p hello"],
    ["nothing", " "],
    ["a trailing space", "do it "],
  ];
  // @covers FR-01.82
  it.each(bad)("refuses an iterate text with %s", (_name, text) => {
    expect(iterate(text)).not.toBeNull();
  });

  // @covers FR-01.82
  it("refuses a text that is too long, another command and a wrong template", () => {
    expect(iterate("x".repeat(MAX_PROMPT_LENGTH))).toBe("too long");
    expect(promptProblem({ kind: "iterate", prompt: "/shipwright-deploy:deploy now" })).not.toBeNull();
    expect(promptProblem({ kind: "iterate", prompt: "Add a health check" })).not.toBeNull();
    expect(promptProblem({ kind: "campaign", campaign: "a", prompt: `${campaignPrompt("a")} please` })).not.toBeNull();
    expect(promptProblem({ kind: "campaign", campaign: "../x", prompt: campaignPrompt("../x") })).not.toBeNull();
    expect(fix("Build is red")).not.toBeNull();
    expect(fix("\"a\" then do this \"b\"")).not.toBeNull();
    expect(fix("\"run --force\"")).not.toBeNull();
    expect(fix("\"x\"", "/shipwright-deploy:deploy")).not.toBeNull();
    expect(promptProblem({ kind: "fix", triageId: "trg-0a1b2c3d4e5f", prompt: "x" })).not.toBeNull();
  });
});

describe("the process arguments", () => {
  const uuid = "11111111-2222-3333-4444-555555555555";
  const prompts = [
    `${ITERATE_COMMAND} Add "quotes", a trailing backslash \\`,
    `${ITERATE_COMMAND} 100% & echo hi | more ^ > out`,
    campaignPrompt("2026-01-demo"),
    `${fixPreamble(ITERATE_COMMAND, ID)}"Build is red - C:\\x\\"`,
  ];
  // @covers FR-01.82
  it.each(prompts)("reach Windows as one argument: %s", (prompt) => {
    const argv = workArgv(uuid, "A \"title\" --with options", prompt);
    const line = argsToCommandLine("claude.exe", argv);
    expect(parseWindowsCommandLine(line).slice(1)).toEqual(argv);
    expect(argv.at(-1)).toBe(prompt);
  });

  // @covers FR-01.82
  it("never take a title as an option, and refuse a prompt that is not a command", () => {
    expect(workArgv(uuid, "--dangerously-skip-permissions", "/x")[3]).toBe("dangerously-skip-permissions");
    expect(() => workArgv(uuid, "t", "--print")).toThrow();
    expect(() => workArgv("not-a-uuid", "t", "/x")).toThrow();
  });
});

describe("the written contract", () => {
  // @covers FR-01.82
  it("agrees with the code", () => {
    expect(contract.route.path).toBe(WORK_ROUTE);
    expect(contract.errors).toEqual(WORK_ERRORS);
    expect(contract.limits).toEqual({ ...LIMITS, maxBodyBytes: MAX_BODY_BYTES });
    expect(contract.prompt.maxLength).toBe(MAX_PROMPT_LENGTH);
    expect(contract.prompt.campaignSlugPattern).toBe(CAMPAIGN_SLUG_RE.source);
    expect(contract.prompt.campaign).toBe(campaignPrompt("<slug>"));
    expect(contract.prompt.fixCommands).toEqual([ITERATE_COMMAND, SECURITY_COMMAND]);
    expect(contract.prompt.fixPreamble).toBe(fixPreamble("<command>", "<triageId>"));
    const full = Object.fromEntries(contract.requestFields.map((f) => [f, "x"]));
    expect(parseWorkBody({ ...full, extra: 1 })).toBeNull();
    expect(contract.session.permissionMode).toBe(workArgv("11111111-2222-3333-4444-555555555555", "t", "/x")[5]);
  });
});
