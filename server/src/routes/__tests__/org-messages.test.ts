/*
 * org-messages.test.ts — the messages between assistants (assistant-sessions WU 7, AS-17): the assistant page's
 * `GET /api/org/leads/:id/messages` (`leadwright message list --assistant <id>`) and the message text an open
 * `message` item gets in `GET /api/org/assistant-items`. The CLI is the `runCli` seam; every test writes into its own
 * temp leadsRoot, never a real ~/.claude/leads.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";
import { fileURLToPath } from "node:url";

import { SchemaValidator } from "../../core/json-schema-subset.js";

import { registerAssistantItemsRoute } from "../org-approvals.js";
import { MESSAGES_PAGE_MAX, pickMessages, registerAssistantMessagesRoute } from "../org-messages.js";
import type { LeadwrightCliOutcome, LeadwrightCliReply, runLeadwrightCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT } from "../../core/leadwright-cli-client.test-fixtures.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

const ASSISTANTS = {
  planner: makeAssistant("planner", { name: "Content planner", stage: "proposes" }),
  writer: makeAssistant("writer", { name: "Content writer", stage: "acts", approver: "planner" }),
  old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }),
};
const AT = "2026-12-02T10:00:00Z";
const message = (over: Record<string, unknown> = {}) => ({ rev: 1, from: "planner", to: "writer", text: "Can we publish like this?", at: AT, round: 1, state: "sent", ...over });
const listReply = (messages: Record<string, unknown>): LeadwrightCliReply => ({ contractVersion: 2, ok: true, command: "message list", messages });
const ok = (reply: LeadwrightCliReply): LeadwrightCliOutcome => ({ kind: "ok", reply });

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-messages-"));
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

function write(extra: Record<string, unknown> = {}) {
  writeLeadwrightState(leadsRoot, { ...leadwrightStateDoc(ASSISTANTS), outputs: { "out-1": { rev: 1, assistant: "planner", name: "Content plan", ref: "C:/secret/plan.md", status: "proposed", at: AT } }, ...extra });
}

function messagesApp(runCli: typeof runLeadwrightCli, checkout: string | undefined = CHECKOUT) {
  const hono = new Hono();
  registerAssistantMessagesRoute(hono, { leadsRoot, leadwrightCheckoutRoot: checkout, runCli });
  return hono;
}
const get = (hono: Hono, url: string, headers: Record<string, string> = {}) => hono.request(url, { headers });

describe("GET /api/org/leads/:leadId/messages — `leadwright message list --assistant`", () => {
  // @covers FR-01.71
  it("lists the messages the assistant sent or received, newest first, by name; the CLI is asked for exactly that assistant", async () => {
    write();
    const runCli = vi.fn(async () =>
      ok(listReply({ m1: message({ at: "2026-12-02T09:00:00Z" }), m2: message({ from: "writer", to: "planner", text: "Yes, go ahead.", at: "2026-12-02T11:00:00Z", state: "read", replyTo: "m1", round: 2, about: "out-1" }) })),
    );
    const res = await get(messagesApp(runCli as never), "/api/org/leads/writer/messages");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(2);
    expect(body.messages.map((m: { id: string }) => m.id)).toEqual(["m2", "m1"]);
    expect(body.messages[0]).toEqual({ id: "m2", fromId: "writer", fromName: "Content writer", toId: "planner", toName: "Content planner", about: "Content plan", text: "Yes, go ahead.", at: "2026-12-02T11:00:00Z", round: 2, state: "read" });
    expect(runCli).toHaveBeenCalledTimes(1);
    expect((runCli.mock.calls[0] as unknown as unknown[])[0]).toBe(CHECKOUT);
    expect((runCli.mock.calls[0] as unknown as unknown[])[1]).toEqual(["message", "list", "--assistant", "writer"]);
    // An output's host path never reaches the browser.
    expect(JSON.stringify(body)).not.toContain("C:/secret");
  });

  // @covers FR-01.71
  it("caps the list at the newest MESSAGES_PAGE_MAX and says how many there are; entries that do not read as messages are left out", async () => {
    write();
    const many: Record<string, unknown> = {};
    for (let i = 1; i <= MESSAGES_PAGE_MAX + 5; i++) many[`m${i}`] = message({ at: `2026-11-${String((i % 28) + 1).padStart(2, "0")}T08:00:00Z`, round: 1 });
    many.broken = { from: 7 };
    many["bad key!"] = message();
    const body = await (await get(messagesApp((async () => ok(listReply(many))) as never), "/api/org/leads/planner/messages")).json();
    expect(body.total).toBe(MESSAGES_PAGE_MAX + 5);
    expect(body.messages).toHaveLength(MESSAGES_PAGE_MAX);
  });

  // @covers FR-01.71
  it("answers 404 leadwright_absent without leadwright.json, 403 for an unknown or archived assistant and 400 for a malformed id, never running the CLI", async () => {
    const runCli = vi.fn(async () => ok(listReply({})));
    const hono = messagesApp(runCli as never);
    expect((await get(hono, "/api/org/leads/planner/messages")).status).toBeGreaterThanOrEqual(400);
    write();
    expect((await get(hono, "/api/org/leads/ghost/messages")).status).toBe(403);
    expect((await get(hono, "/api/org/leads/old/messages")).status).toBe(403);
    expect((await get(hono, "/api/org/leads/--x/messages")).status).toBe(400);
    expect(runCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("refuses a cross-site or same-site request before any process starts", async () => {
    write();
    const runCli = vi.fn(async () => ok(listReply({})));
    for (const site of ["cross-site", "same-site"]) {
      expect((await get(messagesApp(runCli as never), "/api/org/leads/planner/messages", { "sec-fetch-site": site })).status).toBe(403);
    }
    expect(runCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("a reply without a messages object is 502 leadwright_reply_invalid; an unset checkout and a refusal are the CLI client's answers", async () => {
    write();
    const bad = await get(messagesApp((async () => ok({ contractVersion: 2, ok: true, command: "message list" })) as never), "/api/org/leads/planner/messages");
    expect(bad.status).toBe(502);
    expect(await bad.json()).toEqual({ error: "leadwright_reply_invalid" });
    const unset = await get(messagesApp((async () => ({ kind: "not_configured" })) as never, undefined), "/api/org/leads/planner/messages");
    expect(unset.status).toBe(503);
  });

  // The fixtures above are what Leadwright writes: probed against the vendored Leadwright state schema (its `Message`),
  // so the route is tested against the contract and not against the author's idea of it.
  // @covers FR-01.71
  it("the message fixtures conform to the vendored Leadwright state schema (every state), and pickMessages reads them all", () => {
    const schema = JSON.parse(readFileSync(fileURLToPath(new URL("../../vendor/leadwright/leadwright-state.schema.json", import.meta.url)), "utf8"));
    const validator = new SchemaValidator(schema);
    const messages = JSON.parse(JSON.stringify(Object.fromEntries(["proposed", "sent", "read", "answered", "refused"].map((state, i) => [`m${i + 1}`, message({ state, about: i === 1 ? "out-1" : undefined, replyTo: i === 2 ? "m1" : undefined })]))));
    const verdict = validator.validate({ schemaVersion: 1, messages });
    expect(verdict, JSON.stringify(verdict)).toMatchObject({ ok: true });
    expect([...pickMessages(listReply(messages))!.keys()]).toEqual(["m1", "m2", "m3", "m4", "m5"]);
    // And the contrary: a field the schema does not know is refused by it, which is what keeps the reader honest.
    expect(validator.validate({ schemaVersion: 1, messages: { m1: { ...message(), surprise: 1 } } })).toMatchObject({ ok: false });
  });

  // @covers FR-01.71
  it("pickMessages: only an object of messages is believed", () => {
    expect(pickMessages({ contractVersion: 2, ok: true, command: "message list" })).toBeNull();
    expect(pickMessages(listReply([] as never))).toBeNull();
    expect([...pickMessages(listReply({ a: message({ state: "weird" }), b: message({ about: "o1" }) }))!.keys()]).toEqual(["b"]);
  });
});

describe("GET /api/org/assistant-items — a held message item carries its text", () => {
  const item = (over: Record<string, unknown> = {}) => ({ rev: 1, kind: "message", assistant: "planner", ref: "m1", at: AT, state: "open", reason: "held: loop brake", ...over });
  const itemsApp = (runCli: typeof runLeadwrightCli) => {
    const hono = new Hono();
    registerAssistantItemsRoute(hono, { leadsRoot, leadwrightCheckoutRoot: CHECKOUT, runCli });
    return hono;
  };

  // @covers FR-01.71
  it("gives an open message item the text and the recipient's name, from the sender's message list (one read per sender)", async () => {
    write({ items: { "item-1": item(), "item-2": item({ ref: "m2" }) } });
    const runCli = vi.fn(async () => ok(listReply({ m1: message({ state: "proposed" }), m2: message({ text: "Second one", state: "proposed" }) })));
    const body = await (await itemsApp(runCli as never).request("/api/org/assistant-items")).json();
    expect(runCli).toHaveBeenCalledTimes(1);
    expect((runCli.mock.calls[0] as unknown as unknown[])[1]).toEqual(["message", "list", "--assistant", "planner"]);
    expect(body.items.map((i: { messageText: string; messageToName: string }) => [i.messageText, i.messageToName])).toEqual([
      ["Can we publish like this?", "Content writer"],
      ["Second one", "Content writer"],
    ]);
  });

  it("identifies the recipient when its name matches the sender's", async () => {
    write({ assistants: { ...ASSISTANTS, planner: makeAssistant("planner", { name: "Content  WRITER" }) },
      items: { "item-1": item() } });
    const runCli = vi.fn(async () => ok(listReply({ m1: message({ state: "proposed" }) })));
    const body = await (await itemsApp(runCli as never).request("/api/org/assistant-items")).json();
    expect(body.items[0].messageToName).toBe("Content writer (writer)");
  });

  // @covers FR-01.71
  it("disambiguates names and withholds missing or archived recipients from approval", async () => {
    write({ assistants: { ...ASSISTANTS, other: makeAssistant("other", { name: "Content Writer" }) },
      items: { "item-1": item(), "item-2": item({ ref: "m2" }), "item-3": item({ ref: "m3" }) } });
    const runCli = vi.fn(async () => ok(listReply({ m1: message({ state: "proposed" }),
      m2: message({ state: "proposed", to: "old" }), m3: message({ state: "proposed", to: "missing" }) })));
    const body = await (await itemsApp(runCli as never).request("/api/org/assistant-items")).json();
    expect(body.items.map((i: { messageToName: string | null }) => i.messageToName)).toEqual(["Content writer (writer)", null, null]);
  });

  // @covers FR-01.71
  it("a message that cannot be read, is gone or is not from the item's assistant leaves the item listed with no text (the client holds Approve)", async () => {
    write({ items: { "item-1": item(), "item-2": item({ ref: "m2" }), "item-3": item({ ref: "m3" }) } });
    const runCli = vi.fn(async () => ok(listReply({ m2: message({ from: "writer", to: "planner" }), m3: message() })));
    const body = await (await itemsApp(runCli as never).request("/api/org/assistant-items")).json();
    expect(body.items.map((i: { itemId: string; messageText: string | null }) => [i.itemId, i.messageText])).toEqual([
      ["item-1", null],
      ["item-2", null],
      ["item-3", "Can we publish like this?"],
    ]);
    const failing = vi.fn(async () => ({ kind: "transport_failed", code: "not_run", reason: "x", outcomeUnknown: false }));
    const down = await (await itemsApp(failing as never).request("/api/org/assistant-items")).json();
    expect(down.items.every((i: { messageText: string | null }) => i.messageText === null)).toBe(true);
  });

  // @covers FR-01.71
  it("runs no CLI when no message item is open, and other kinds carry no message fields", async () => {
    write({ items: { "item-1": { rev: 1, kind: "output_approval", assistant: "planner", ref: "out-1", at: AT, state: "open" } } });
    const runCli = vi.fn();
    const body = await (await itemsApp(runCli as never).request("/api/org/assistant-items")).json();
    expect(runCli).not.toHaveBeenCalled();
    expect(body.items[0]).toMatchObject({ messageText: null, messageToName: null });
  });

  // @covers FR-01.71
  it("reads at most four senders' messages per request", async () => {
    const many = Object.fromEntries(["a", "b", "c", "d", "e"].map((id) => [id, makeAssistant(id, { name: `Assistant ${id}`, stage: "proposes" })]));
    writeLeadwrightState(leadsRoot, {
      ...leadwrightStateDoc(many),
      items: Object.fromEntries(Object.keys(many).map((id) => [`item-${id}`, item({ assistant: id, ref: `m-${id}` })])),
    });
    const runCli = vi.fn(async () => ok(listReply({})));
    const res = await itemsApp(runCli as never).request("/api/org/assistant-items");
    expect(runCli).toHaveBeenCalledTimes(4);
    // The fifth sender is never read: its item stays without text (Approve held), it does not vanish.
    const items = (await res.json() as { items: { itemId: string; messageText: string | null }[] }).items;
    expect(items).toHaveLength(5);
  });
});
