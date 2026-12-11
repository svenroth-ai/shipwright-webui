import { unlinkSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { substitutePlaceholders, type SubstitutionContext } from "./actions-substitute.js";
import { buildCdPrefix, buildCopyCommands, type CopyCommandForms } from "./launcher.js";
import { buildCodextenderCommands } from "./launcher-codextender.js";
import { extractTokenFilePath } from "./launcher-codextender.smoke-helpers.js";

const sessionUuid = "00000000-0000-0000-0000-000000000001";
const cwd = "C:\\01_Development\\demo";
const shellForms = ["powershell", "cmd", "posix"] as const;

function wrap(claudeCommands: CopyCommandForms, maxContextTokens?: number) {
  const commands = buildCodextenderCommands({
    cwd,
    baseUrl: "http://127.0.0.1:4000",
    authToken: "test-master-key",
    claudeCommands,
    maxContextTokens,
  });
  unlinkSync(extractTokenFilePath(commands.posix, "posix"));
  return commands;
}

describe("interactive Codextender launches", () => {
  // @covers FR-01.74
  it("supports quoted executables and an existing auto flag without touching a prompt that names the flag", () => {
    const commands = wrap({
      powershell: buildCdPrefix("powershell", cwd) + "& 'claude' --permission-mode 'auto' 'mention --permission-mode default'",
      cmd: buildCdPrefix("cmd", cwd) + '"claude.exe" --permission-mode="auto" "mention --permission-mode default"',
      posix: buildCdPrefix("posix", cwd) + "'claude' --name 'mention --permission-mode default'",
    });
    expect(commands.powershell).toContain("& 'claude' --permission-mode 'auto' 'mention --permission-mode default'");
    expect(commands.cmd).toContain('"claude.exe" --permission-mode="auto" "mention --permission-mode default"');
    expect(commands.posix).toContain("'claude' --permission-mode auto --name 'mention --permission-mode default'");
  });

  // @covers FR-01.74
  it.each(['--permission-mode="auto"', '"--permission-mode" "auto"'])(
    "preserves one auto option in a shared template: %s", (option) => {
      const commands = wrap({
        powershell: buildCdPrefix("powershell", cwd) + `claude ${option}`,
        cmd: buildCdPrefix("cmd", cwd) + `claude ${option}`,
        posix: buildCdPrefix("posix", cwd) + `claude ${option}`,
      });
      for (const shell of shellForms) expect(commands[shell]).toContain(`claude ${option}`);
    },
  );

  // @covers FR-01.74
  it("recognizes a POSIX flag formed from adjacent quoted segments", () => {
    const plain = buildCopyCommands({ sessionUuid, cwd });
    plain.posix = buildCdPrefix("posix", cwd) + `claude --permission-"mode" auto`;
    expect(wrap(plain).posix).toContain(`claude --permission-"mode" auto`);
  });

  // @covers FR-01.74
  it("rejects a shared mode value with literal single quotes in cmd", () => {
    const invocation = "claude --permission-mode='auto'";
    const forms = Object.fromEntries(shellForms.map((shell) => [shell, buildCdPrefix(shell, cwd) + invocation]));
    expect(() => wrap(forms as CopyCommandForms)).toThrow(/Codextender requires auto permission mode/);
  });

  // @covers FR-01.74
  it("treats a flag-shaped task title as the value of --name", () => {
    const commands = wrap(buildCopyCommands({ sessionUuid, cwd, title: "--permission-mode=default" }));
    for (const shell of shellForms) {
      expect(commands[shell]).toMatch(/claude --permission-mode auto/);
      expect(commands[shell]).toMatch(/--name ['"]--permission-mode=default['"]/);
    }
  });

  // @covers FR-01.74
  it.each([
    "claude --permission-mode default",
    "claude --permission-mode auto --permission-mode auto",
    "helper claude",
    "claude --name demo; echo --permission-mode auto",
    "claude --name demo # --permission-mode auto",
    "claude --permission-mode auto\n",
    "claude --name 'demo\r\ntext'",
  ])(
    "rejects an ambiguous or conflicting template: %s", (invocation) => {
      const commands = buildCopyCommands({ sessionUuid, cwd });
      commands.posix = buildCdPrefix("posix", cwd) + invocation;
      expect(() => wrap(commands)).toThrow(/Codextender requires/);
    },
  );
  // @covers FR-01.74
  it.each([undefined, 1_050_000])("leaves the server classifier flag unassigned with context window %s", (maxContextTokens) => {
    const commands = wrap(buildCopyCommands({ sessionUuid, cwd }), maxContextTokens);
    for (const shell of shellForms) {
      const start = commands[shell].indexOf("claude --");
      expect(start).toBeGreaterThan(0);
      // Clearing an inherited value is allowed; giving Claude a value is not.
      const prefix = commands[shell].slice(0, start);
      const unset = {
        powershell: "$env:CLAUDE_CODE_AUTO_MODE_SERVER = $null; ",
        cmd: 'set "CLAUDE_CODE_AUTO_MODE_SERVER=" && ',
        posix: "unset CLAUDE_CODE_AUTO_MODE_SERVER && ",
      }[shell];
      expect(prefix).toContain(unset);
      expect(prefix.replace(unset, "")).not.toContain("CLAUDE_CODE_AUTO_MODE_SERVER");
    }
  });

  // @covers FR-01.74
  it.each([
    { label: "manual", slashCommand: undefined },
    { label: "campaign", slashCommand: "/shipwright-iterate --campaign test" },
    { label: "resume", slashCommand: undefined, resume: true },
  ])("adds auto mode without replacing the $label command arguments", ({ slashCommand, resume }) => {
    const plain = buildCopyCommands({ sessionUuid, cwd, title: "demo task", slashCommand, resume });
    const commands = wrap(plain);
    for (const shell of shellForms) {
      const original = plain[shell].slice(buildCdPrefix(shell, cwd).length);
      expect(commands[shell]).toContain(original.replace("claude ", "claude --permission-mode auto "));
      expect(commands[shell]).not.toMatch(/--settings|dontAsk/);
    }
  });

  // @covers FR-01.74
  it.each(["", " \t"])("adds auto mode to a rendered Iterate template with extra whitespace %j", (padding) => {
    const ctx: SubstitutionContext = {
      project: { id: "demo", path: cwd },
      task: { uuid: sessionUuid, title: "Iterate fixture", phase: "", phase_label: "" },
      pluginDirs: [],
      allowedPhaseIds: new Set(),
      actionId: "new-iterate",
    };
    const render = (shell: (typeof shellForms)[number]) => substitutePlaceholders(
      `{cd.prefix}${padding}claude --session-id {task.uuid} /shipwright-iterate`, ctx, shell,
    );
    const commands = wrap({ powershell: render("powershell"), cmd: render("cmd"), posix: render("posix") });
    for (const shell of shellForms) {
      expect(commands[shell]).toContain(`${padding}claude --permission-mode auto --session-id ${sessionUuid} /shipwright-iterate`);
    }
  });
});
