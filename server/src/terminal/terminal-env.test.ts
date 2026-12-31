/*
 * The user's terminal does not get the variable the server sets for its own children (server-process-env.ts).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { defaultCliChildSpawn } from "../core/cli-child-spawn.js";
import { createHostSpawnFn, type HostLink } from "../pty-host/host-client.js";
import { createNodePtySpawnFn } from "./routes.js";

const pty = vi.hoisted(() => ({ env: [] as Record<string, string | undefined>[] }));
vi.mock("@lydell/node-pty", () => ({ spawn: (_f: string, _a: string[], o: { env: Record<string, string> }) => { pty.env.push(o.env); return {}; } }));

const NAME = "NoDefaultCurrentDirectoryInExePath";

describe("the variable against a bare program name in the working folder", () => {
  const before = process.env[NAME];
  beforeAll(async () => {
    delete process.env[NAME]; // a server started from an ordinary shell
    await import("../core/server-process-env.js");
  });
  afterAll(() => {
    delete process.env.SHIPWRIGHT_ADDED_NO_CWD_LOOKUP;
    if (before === undefined) delete process.env[NAME];
    else process.env[NAME] = before;
  });

  it("is not in either terminal pty's environment", async () => {
    (await createNodePtySpawnFn())("shell", [], { cwd: process.cwd() });
    const link = { isDead: false, register: () => ({}), handleFor: () => ({}), send: (m: { env: Record<string, string> }) => pty.env.push(m.env) };
    createHostSpawnFn(link as unknown as HostLink)("shell", [], { cwd: process.cwd() });
    expect(pty.env).toHaveLength(2);
    for (const env of pty.env) {
      expect(env).not.toHaveProperty(NAME);
      expect(env).not.toHaveProperty("SHIPWRIGHT_ADDED_NO_CWD_LOOKUP");
      expect(env.SHIPWRIGHT_WEBUI).toBe("1");
    }
  });

  it("is in the environment of a child of the server", async () => {
    const git = await defaultCliChildSpawn("git", ["-c", `alias.probe=!printenv ${NAME}`, "probe"], { timeoutMs: 30_000, env: { ...process.env } });
    expect(git.stdout.trim()).toBe("1");
  });
});
