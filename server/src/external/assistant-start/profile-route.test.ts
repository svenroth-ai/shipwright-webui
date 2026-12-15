import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { ASSISTANT, SESSION_UUID, makeLeadsFixture } from "./assistant-start.test-fixtures.js";
import { TOKEN, harness } from "./start-route.test-fixtures.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

// @covers FR-01.10
it.each([true, false])("interrupted launch consults only the selected profile (transcript there: %s)", async (there) => {
  const fixture = makeLeadsFixture();
  try {
    const home = path.join(fixture.root, "fake-home");
    const profile = path.join(fixture.root, "separate");
    const recorded = path.join(there ? profile : path.join(home, ".claude"), "projects", "fixture");
    mkdirSync(recorded, { recursive: true });
    writeFileSync(path.join(recorded, SESSION_UUID + ".jsonl"), "{}\n");
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    vi.stubEnv("CLAUDE_CONFIG_DIR", profile);
    vi.resetModules();
    const { SessionWatcher } = await import("../../core/session-watcher.js");
    const watcher = new SessionWatcher();
    const h = harness(fixture, {
      transcript: (await watcher.findByUuid(SESSION_UUID)) !== null,
      task: {
        state: "awaiting_external_start", launchedAt: "2026-12-01T09:00:00.000Z",
        assistantSession: {
          assistant: ASSISTANT, runId: "fixture-run", mode: "start", startedAt: "2026-12-01T09:00:00.000Z",
          owner: { pid: 999999999, instance: "before-restart" },
        },
      },
    });
    const response = await h.post({ "x-leadwright-daemon-token": TOKEN });
    expect(response.status).toBe(200);
    expect((await response.json()).mode).toBe(there ? "resume" : "start");
    expect(h.spawn.mock.calls[0][1].claude?.args.slice(0, 2)).toEqual([there ? "--resume" : "--session-id", SESSION_UUID]);
  } finally {
    fixture.cleanup();
  }
});
