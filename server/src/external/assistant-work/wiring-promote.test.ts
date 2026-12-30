/*
 * A work session's start promotes its triage card: the production wiring must
 * drop the kept `due` answers, which list expired triage parks.
 */
import { describe, expect, it, vi } from "vitest";

import { createReminderDueCache } from "../../core/reminder-due-cache.js";
import { wireAssistantWork } from "./wiring.js";

const seen = vi.hoisted(() => ({ promote: undefined as undefined | ((input: unknown) => Promise<unknown>) }));

vi.mock("../../core/triage-cli-runner.js", () => ({ runTriageCli: async () => ({ kind: "ok" }) }));
vi.mock("./route.js", () => ({
  createWorkRouter: (deps: { promote: (input: unknown) => Promise<unknown> }) => {
    seen.promote = deps.promote;
    return {};
  },
}));

describe("assistant work wiring", () => {
  it("drops the kept reminder answers when it promotes a triage card", async () => {
    let calls = 0;
    const cache = createReminderDueCache({
      read: async () => ({ kind: "failed", reason: `${++calls}` }),
      sourceStamp: async () => "",
      storeStamp: async () => "",
    });
    await cache.read("p");
    await cache.read("p");
    expect(calls).toBe(1);
    wireAssistantWork({ dataDir: "unused" } as Parameters<typeof wireAssistantWork>[0]);
    await seen.promote!({ projectRoot: "p", operation: "promote", itemId: "trg-aaaa1111" });
    await cache.read("p");
    expect(calls).toBe(2);
  });
});
