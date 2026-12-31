/* The open Inbox page says so in a header; the address is the one every other reader asks. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

import type { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { createInboxRouter } from "./routes.js";

const dir = mkdtempSync(path.join(os.tmpdir(), "sw-inbox-open-"));
writeFileSync(path.join(dir, "sw.py"), "");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// @covers FR-01.01
describe("GET /api/external/inbox for a 2.0 project", () => {
  it("reads as for the board only when the header says the Inbox is showing", async () => {
    const read = vi.fn(() => ({ status: null, error: null }));
    const app = createInboxRouter({
      store: { list: () => [], persist: async () => {} } as unknown as SdkSessionsStore,
      watcher: { findByUuid: async () => null } as never,
      ptyManager: { get: () => undefined, peekTerminalText: () => null } as never,
      getKnownProjectIds: () => ["p"],
      getProjectById: () => ({ id: "p", path: dir, settings: { shipwrightVersion: "2.0" } }) as never,
      swReader: { read },
    });
    await app.request("/api/external/inbox");
    expect(read).toHaveBeenLastCalledWith(dir, false);
    await app.request("/api/external/inbox", { headers: { "x-shipwright-inbox": "open" } });
    expect(read).toHaveBeenLastCalledWith(dir, true);
  });
});
