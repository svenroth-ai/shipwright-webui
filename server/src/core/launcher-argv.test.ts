/*
 * launcher-argv.test.ts — the shared argv model behind the terminal command
 * strings and the chat argv (FR-01.86, E-2): token form of session, add-dir,
 * resume/fork, name and plugin dirs.
 */
import { describe, expect, it } from "vitest";

import { buildArgv, launchFlagTokens } from "./launcher-argv.js";

const base = { sessionUuid: "11111111-2222-4333-8444-555555555555", cwd: "/w/p", pluginDirs: ["/a", "/b"], title: "My task" };

describe("launchFlagTokens", () => {
  it("fresh: session id, add-dir, name, every plugin dir", () => { // @covers FR-01.86
    const t = launchFlagTokens(buildArgv({ ...base, resume: false }));
    expect(t).toEqual(expect.arrayContaining(["--session-id", base.sessionUuid, "--add-dir", "/w/p", "--name", "My task"]));
    expect(t.filter((x) => x === "--plugin-dir")).toHaveLength(2);
    expect(t).not.toContain("--resume");
  });

  it("resume: --resume without --session-id", () => { // @covers FR-01.86
    const t = launchFlagTokens(buildArgv({ ...base, resume: true }));
    expect(t).toEqual(expect.arrayContaining(["--resume", base.sessionUuid]));
    expect(t).not.toContain("--session-id");
  });

  it("fork: resumes the parent, forks, and binds the new session id", () => { // @covers FR-01.86
    const t = launchFlagTokens(buildArgv({ ...base, resume: false, fork: true, parentSessionUuid: "99999999-8888-4777-8666-555555555555" }));
    expect(t).toEqual(expect.arrayContaining(["--resume", "99999999-8888-4777-8666-555555555555", "--fork-session", "--session-id", base.sessionUuid]));
  });
});
