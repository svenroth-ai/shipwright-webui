/* A refusal of the operator-route guard reads as words on each Shipwright 2.0 write. Invented ids. */
import { afterEach, describe, expect, it, vi } from "vitest";

import { sendSwAnswer } from "./swInboxApi";
import { continueSwChange, startSwChange, startSwDraft, stopSwRun } from "./swStart";

const refuse = (reason: string) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "operator_route_refused", reason }), { status: 403 })));
const writes: Array<[string, () => Promise<unknown>]> = [
  ["new change", () => startSwChange("p", { title: "t", description: "", client: "claude", mode: "guided" })],
  ["launch a draft", () => startSwDraft("p", "d")],
  ["resume", () => continueSwChange("p", "c")],
  ["stop", () => stopSwRun("p", "c")],
  ["resume from the Inbox", () => sendSwAnswer("p", "c", { type: "resume", question: "q" })],
];

afterEach(() => vi.unstubAllGlobals());

// @covers FR-01.01
describe("a write refused by the operator-route guard", () => {
  it.each(writes)("names the trusted addresses: %s", async (_name, write) => {
    refuse("origin_untrusted");
    await expect(write()).rejects.toThrow(/open it from one of its trusted addresses/);
  });

  it.each(writes)("asks for a secure connection over plain http: %s", async (_name, write) => {
    refuse("sec_fetch_site_missing");
    await expect(write()).rejects.toThrow(/needs a secure connection.*https/);
  });
});
