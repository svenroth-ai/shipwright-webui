/*
 * org-work-proposal.test.ts — the Inbox list carries the whole text of a work
 * proposal, and warns instead of showing a text that is not what would run
 * (FR-01.82).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { arrange, fixture, type Fixture } from "../../external/assistant-work/work.test-fixtures.js";
import { registerAssistantItemsRoute } from "../org-assistant-items.js";
import { approvalStatement, MISMATCH_WARNING } from "../org-work-proposal.js";

let fx: Fixture;
beforeEach(() => void (fx = fixture()));
afterEach(() => fx.cleanup());

const long = `/shipwright-iterate --autonomous ${"Check every handler for a missing timeout. ".repeat(30)}End.`;

async function listed() {
  const app = new Hono();
  registerAssistantItemsRoute(app, { leadsRoot: fx.leads });
  const res = await app.request("/api/org/assistant-items", { headers: { "sec-fetch-site": "same-origin" } });
  const body = (await res.json()) as { items: { reason: string; messageText: string | null; work: string | null }[] };
  return body.items[0];
}

function edit(change: (doc: { items: Record<string, { reason: string }>; runtime: { requests: Record<string, { text: string }> } }) => void) {
  const file = path.join(fx.leads, "leadwright.json");
  const doc = JSON.parse(readFileSync(file, "utf8"));
  change(doc);
  writeFileSync(file, JSON.stringify(doc));
}

describe("a work proposal in the Inbox list", () => {
  // @covers FR-01.82
  it("names the folder and carries the whole text, uncut", async () => {
    arrange(fx, { prompt: long, item: { state: "open" } });
    const item = await listed();
    expect(long.length).toBeGreaterThan(1000);
    expect(item.messageText).toBe(`${approvalStatement(fx.project)}\n\n${item.reason}`);
    expect(item.messageText!.endsWith(long)).toBe(true);
    expect(item.work).toBe("startable");
  });

  // @covers FR-01.82
  it("leaves an ordinary task proposal alone", async () => {
    arrange(fx, { item: { state: "open" } });
    edit((doc) => void delete (doc.runtime.requests["req-1"] as { work?: unknown }).work);
    const item = await listed();
    expect(item.messageText).toBeNull();
    expect(item.work).toBeNull();
  });

  // @covers FR-01.82
  it("warns when the shown text does not end with the stored command", async () => {
    arrange(fx, { item: { state: "open" } });
    edit((doc) => void (doc.items["item-1"].reason = "Start a harmless session"));
    expect(await listed()).toMatchObject({ messageText: MISMATCH_WARNING, work: "mismatch" });
  });

  // @covers FR-01.82
  it("warns when the stored command is not the one the approval is bound to", async () => {
    arrange(fx, { item: { state: "open" } });
    edit((doc) => void (doc.runtime.requests["req-1"].text = "/shipwright-iterate --autonomous Something else"));
    expect(await listed()).toMatchObject({ messageText: MISMATCH_WARNING, work: "mismatch" });
  });
});
