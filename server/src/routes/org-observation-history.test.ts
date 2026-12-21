import { expect, it } from "vitest";
import { ok, post, SAME_ORIGIN, setup } from "./org-assistant-wizard.fixtures.js";

const route = "/api/org/assistants/observation-history-source";
const session = "12345678-1234-4123-8123-123456789abc";
const project = "C:/allowed/Studio";
const firstAt = "2026-04-01T08:00:00.000Z";
const lastAt = "2026-04-04T11:00:00.000Z";

it("uses one exact project and does not forward untrusted native metadata", async () => { // @covers FR-01.71
  const { app, runOperatorCli } = setup();
  const draft = { session, client: "claude", project, readRoots: [project], protectedReadRoots: [] };
  expect((await app.request(route, post(draft, { ...SAME_ORIGIN, origin: "https://different.example" }))).status).toBe(403);
  expect((await app.request(route, post({ ...draft, assistant: "other" }))).status).toBe(400);
  expect(runOperatorCli).not.toHaveBeenCalled();
  runOperatorCli.mockResolvedValue(ok({ source: { status: "available", project, firstAt, lastAt, incomplete: false,
    title: "Private title", rollout: "Private native path" } }));
  const response = await app.request(route, post(draft));
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ status: "available", project, firstAt, lastAt, incomplete: false });
  expect(runOperatorCli).toHaveBeenCalledExactlyOnceWith("C:/lw", ["observation", "history-source", session], expect.objectContaining({
    requiredCommandUsage: "observation history-source <session> --stdin",
    input: { historySource: { client: "claude", project }, record: { readRoots: [project], protectedReadRoots: [] } },
  }));
});

it("uses saved assistant scope only and reports unsupported backends without a fallback read", async () => { // @covers FR-01.71
  const { app, runOperatorCli } = setup();
  const saved = { session, client: "codex", project, assistant: "watcher" };
  runOperatorCli.mockResolvedValueOnce({ kind: "transport_failed", code: "command_unsupported", reason: "private marker", outcomeUnknown: false });
  expect(await (await app.request(route, post(saved))).json()).toEqual({ status: "unsupported" });
  expect(runOperatorCli).toHaveBeenCalledExactlyOnceWith("C:/lw", ["observation", "history-source", session, "--assistant", "watcher"],
    expect.objectContaining({ input: { historySource: { client: "codex", project } } }));
  runOperatorCli.mockResolvedValueOnce(ok({ source: { status: "available", project: "C:/foreign", firstAt, lastAt, incomplete: false } }));
  expect((await app.request(route, post(saved))).status).toBe(503);
  runOperatorCli.mockResolvedValueOnce(ok({ source: { status: "unavailable", title: "Private title" } }));
  expect(await (await app.request(route, post(saved))).json()).toEqual({ status: "unavailable" });
});
