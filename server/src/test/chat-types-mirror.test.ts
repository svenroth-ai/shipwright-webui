/*
 * Drift guard: the chat model, server source of truth vs the client's verbatim mirror
 * (DO-NOT #7 / ADR-080, FR-01.86, mini-plan step 1).
 *
 *   server  chat/chat-types.ts   (minus the server-only ChatRefusal class)
 *   client  client/src/types/chatWire.ts
 *
 * Comments are stripped before the comparison, so wording may differ but every type, literal and
 * code may not.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

export function stripTsComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => (line.trimStart().startsWith("//") ? "" : line.replace(/\s\/\/\s.*$/, "")))
    .join("\n");
}
const squash = (s: string): string => s.replace(/\s+/g, " ").trim();

export function serverModel(): string {
  const full = stripTsComments(readFileSync(resolve(ROOT, "server/src/chat/chat-types.ts"), "utf-8"));
  const cut = full.indexOf("export class ChatRefusal");
  return squash(cut >= 0 ? full.slice(0, cut) : full);
}
export function clientModel(): string {
  return squash(stripTsComments(readFileSync(resolve(ROOT, "client/src/types/chatWire.ts"), "utf-8")));
}

// @covers FR-01.86
describe("chat types: server model vs client mirror", () => {
  it("the client mirror equals the server model, comments aside", () => {
    expect(clientModel()).toBe(serverModel());
  });

  it("a literal removed from the client mirror is detected", () => {
    const broken = clientModel().replace('"too_many_frames"', "");
    expect(broken).not.toBe(serverModel());
    const noPong = clientModel().replace('type: "pong"', 'type: "pang"');
    expect(noPong).not.toBe(serverModel());
  });

  it("the guard really covers modes, frame discriminators and codes", () => {
    const model = serverModel();
    for (const needle of ['"acceptEdits"', 'type: "snapshot"', 'type: "ping"', 'type: "pong"', '"spawn_failed"', '"idle_timeout"']) expect(model).toContain(needle);
  });

  it("the inbound frame limit the page checks equals the one the server enforces", async () => {
    const { CHAT_LIMITS } = await import("../chat/chat-limits.js");
    const { CHAT_INBOUND_FRAME_BYTES } = await import("../chat/chat-types.js");
    expect(CHAT_LIMITS.inboundFrameBytes).toBe(CHAT_INBOUND_FRAME_BYTES);
    expect(clientModel()).toContain(`export const CHAT_INBOUND_FRAME_BYTES = ${CHAT_INBOUND_FRAME_BYTES / 1024} * 1024;`);
  });
});
