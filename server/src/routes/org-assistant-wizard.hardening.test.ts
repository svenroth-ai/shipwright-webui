/*
 * org-assistant-wizard.hardening.test.ts - hardening cases of org-assistant-wizard.test (split out to keep each file under 300 lines; pure move).
 */
import { describe, expect, it } from "vitest";
import type { LeadwrightCliOutcome } from "../core/leadwright-cli-client.js";
import { WIZARD_CLIENT_HEADER } from "./org-assistant-wizard.js";
import { SAME_ORIGIN, ABSENT, BROKEN, ok, INTENT, setup, post } from "./org-assistant-wizard.fixtures.js";

describe("plan-review hardening — reads a page on another site can start, bodies, unreadable write replies", () => {
  // @covers FR-01.73
  it("a GET the browser marks cross-site or same-site is refused before any Leadwright process starts", async () => {
    const { app, runCli, checkContract } = setup({ readState: () => ABSENT });
    for (const site of ["cross-site", "same-site"]) {
      for (const url of ["/api/org/assistants/skill-check?target=planner", "/api/org/assistants/wake-options", "/api/org/assistants/create-availability"]) {
        const res = await app.request(url, { headers: { "sec-fetch-site": site } });
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: "cross_site_read_refused" });
      }
    }
    expect(runCli).not.toHaveBeenCalled();
    expect(checkContract).not.toHaveBeenCalled();
    expect((await app.request("/api/org/assistants/create-availability", { headers: { "sec-fetch-site": "same-origin" } })).status).toBe(200);
  });

  // @covers FR-01.73
  it("a check ended at the deadline keeps its slot until its process is really gone, so the cap bounds live processes (WU 14C)", async () => {
    const { app, runCli } = setup();
    const closers: Array<() => void> = [];
    const killed: LeadwrightCliOutcome = { kind: "transport_failed", code: "not_run", reason: "timed out", outcomeUnknown: true };
    runCli.mockImplementation(async (_root, _args, opts) => {
      closers.push((opts as { onClosed: () => void }).onClosed);
      return killed;
    });
    expect((await app.request("/api/org/assistants/skill-check?target=planner")).status).toBe(502);
    expect((await app.request("/api/org/assistants/skill-check?target=publisher")).status).toBe(502);
    // Both answers settled, both children still alive: nothing new may start.
    const third = await app.request("/api/org/assistants/skill-check?target=writer");
    expect(third.status).toBe(429);
    expect(runCli).toHaveBeenCalledTimes(2);
    closers[0]();
    runCli.mockResolvedValue(ok({ skill: "x", durationMs: 1, intent: INTENT, control: { underControl: true, changedSinceControl: false } }));
    expect((await app.request("/api/org/assistants/skill-check?target=writer")).status).toBe(200);
  });

  // @covers FR-01.73
  it("a check that ended with its process (a reply, or nothing started) frees its slot at once", async () => {
    const { app, runCli } = setup();
    runCli.mockResolvedValue({ kind: "not_configured" });
    for (const target of ["planner", "publisher", "writer", "editor"]) expect((await app.request(`/api/org/assistants/skill-check?target=${target}`)).status).toBe(503);
    expect(runCli).toHaveBeenCalledTimes(4);
  });

  // @covers FR-01.73
  it("the same skill check runs once while it is running, and a third different target is busy", async () => {
    const { app, runCli } = setup();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const reply = ok({ skill: "x", durationMs: 1, intent: INTENT, control: { underControl: true, changedSinceControl: false } });
    runCli.mockImplementation(async () => {
      await gate;
      return reply;
    });
    const a1 = app.request("/api/org/assistants/skill-check?target=planner");
    const a2 = app.request("/api/org/assistants/skill-check?target=planner");
    const b = app.request("/api/org/assistants/skill-check?target=publisher");
    await new Promise((r) => setTimeout(r, 0));
    const c = await app.request("/api/org/assistants/skill-check?target=writer");
    expect(c.status).toBe(429);
    expect(await c.json()).toEqual({ error: "busy" });
    release();
    expect((await a1).status).toBe(200);
    expect((await a2).status).toBe(200);
    expect((await b).status).toBe(200);
    expect(runCli).toHaveBeenCalledTimes(2);
    expect((await app.request("/api/org/assistants/skill-check?target=writer")).status).toBe(200);
  });

  // @covers FR-01.73
  it("a create Leadwright answered ok to, with a reply this server cannot read, says the outcome is unknown", async () => {
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce(ok({ id: "publisher" }));
    const res = await app.request("/api/org/assistants", post({ id: "publisher", record: { name: "Publisher" } }));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "leadwright_reply_invalid", outcomeUnknown: true });
  });

  // @covers FR-01.73
  it("a POST body over 64 KB is refused before it is parsed or the CLI runs; a task result read honours a broken state file", async () => {
    const { app, runOperatorCli, runCli } = setup({ readState: () => BROKEN });
    const big = JSON.stringify({ id: "publisher", record: { name: "x".repeat(70 * 1024) } });
    const res = await app.request("/api/org/assistants", { method: "POST", headers: { ...SAME_ORIGIN, "content-length": String(big.length) }, body: big });
    expect(res.status).toBe(413);
    expect(runOperatorCli).not.toHaveBeenCalled();
    expect((await app.request("/api/org/assistants/skill-check-task/0b3c9a8e-0000-4000-8000-000000000001")).status).toBe(502);
    expect(runCli).not.toHaveBeenCalled();
  });
});

describe("code-review hardening — client header, refused writes keep their outcome", () => {
  // @covers FR-01.73
  it("a GET without the wizard client's header starts nothing (plain-http origins send no Sec-Fetch-Site)", async () => {
    const { router, runCli } = setup();
    const res = await router.request("/api/org/assistants/skill-check?target=planner");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "client_header_required" });
    expect(runCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("a HEAD (answered by the GET handlers) gets the same checks: no header or cross-site starts nothing", async () => {
    const { router, runCli, checkContract } = setup({ readState: () => ABSENT });
    for (const url of ["/api/org/assistants/skill-check?target=planner", "/api/org/assistants/create-availability"]) {
      expect((await router.request(url, { method: "HEAD" })).status).toBe(403);
      expect((await router.request(url, { method: "HEAD", headers: { "sec-fetch-site": "cross-site", [WIZARD_CLIENT_HEADER]: "wizard" } })).status).toBe(403);
    }
    expect(runCli).not.toHaveBeenCalled();
    expect(checkContract).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("a create Leadwright refused with exit failed and no `applied` says the outcome is unknown, never its message", async () => {
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce({ kind: "refused", exit: "failed", reply: { contractVersion: 2, ok: false, command: "state create", error: { code: "failed", message: "C:\\x broke" } } } as never);
    const res = await app.request("/api/org/assistants", post({ id: "publisher", record: { name: "P" } }));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body).toMatchObject({ error: "leadwright_failed", applied: null, outcomeUnknown: true });
    expect(body).not.toHaveProperty("message");
    runOperatorCli.mockResolvedValueOnce({ kind: "refused", exit: "busy", reply: { contractVersion: 2, ok: false, command: "state create", error: { code: "busy", message: "locked" } } } as never);
    expect(await (await app.request("/api/org/assistants", post({ id: "publisher", record: { name: "P" } }))).json()).toEqual({ error: "busy", retryable: true });
  });
});

describe("doubt-review hardening — writes whose outcome is not a clean refusal", () => {
  // @covers FR-01.73
  it("a contract mismatch in a write's own reply is outcome unknown, and the CLI's `actual` never reaches the browser", async () => {
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce({ kind: "contract_mismatch", expected: 1, actual: { path: "C:/secret/dir" } } as never);
    const res = await app.request("/api/org/assistants", post({ id: "publisher", record: { name: "P" } }));
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "leadwright_contract_mismatch", outcomeUnknown: true });
    expect(text).not.toContain("secret");
  });
});
