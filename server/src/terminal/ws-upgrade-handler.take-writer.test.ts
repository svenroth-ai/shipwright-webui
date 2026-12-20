/*
 * ws-upgrade-handler.take-writer.test.ts — the `take-writer` inbound message and the
 * `writer-demoted` / `writer-promoted` envelopes (FR-01.28).
 */

import { describe, expect, it } from "vitest";

import { buildWsHandlers, isWSInbound } from "./ws-upgrade-handler.js";
import { flushAsync, makeCtx, makePtyManager, makeTask, makeWs, readSent } from "./ws-upgrade-handler.fixtures.js";

const TAKE = JSON.stringify({ type: "take-writer" });

describe("take-writer wire message", () => {
  // @covers FR-01.28
  it("passes the inbound validation", () => {
    expect(isWSInbound({ type: "take-writer" })).toBe(true);
  });

  // @covers FR-01.28
  it("AC-2: a READER's take-writer reaches the manager with the connection token and writes nothing", () => {
    const pm = makePtyManager({ attachResult: { role: "reader", hadPriorWriter: false } });
    const handlers = buildWsHandlers(makeCtx({ ptyManager: pm }));
    const ws = makeWs();
    handlers.onOpen?.({} as Event, ws as never);
    handlers.onMessage?.({ data: TAKE } as MessageEvent, ws as never);
    expect(pm.__mocks.takeWriter).toHaveBeenCalledTimes(1);
    expect(pm.__mocks.takeWriter.mock.calls[0]![0]).toBe("task-1");
    expect(pm.__mocks.write).not.toHaveBeenCalled();
    expect(pm.__mocks.resize).not.toHaveBeenCalled();
    expect(readSent(ws).map((m) => (m as { type: string }).type)).not.toContain("read_only");
  });

  // @covers FR-01.28
  it("a connection the manager does not know (role null) is ignored", () => {
    const pm = makePtyManager();
    pm.__mocks.getRole.mockReturnValue(null);
    const handlers = buildWsHandlers(makeCtx({ ptyManager: pm }));
    const ws = makeWs();
    handlers.onOpen?.({} as Event, ws as never);
    handlers.onMessage?.({ data: TAKE } as MessageEvent, ws as never);
    expect(pm.__mocks.takeWriter).not.toHaveBeenCalled();
  });

  // @covers FR-01.28
  it("AC-5: a replay-only (finished) task has no message handler at all", () => {
    const handlers = buildWsHandlers(makeCtx({ task: makeTask({ state: "done" }) }));
    expect(handlers.onMessage).toBeUndefined();
  });

  // @covers FR-01.28
  it("AC-2/AC-3: the subscription announces writer-promoted and writer-demoted to its own socket", async () => {
    const pm = makePtyManager({ attachResult: { role: "reader", hadPriorWriter: false } });
    const handlers = buildWsHandlers(makeCtx({ ptyManager: pm }));
    const ws = makeWs();
    handlers.onOpen?.({} as Event, ws as never);
    await flushAsync();
    const sub = pm.__mocks.subscribeForConnection.mock.calls[0]![2] as {
      onPromoteToWriter: () => void;
      onDemoteToReader: () => void;
    };
    sub.onPromoteToWriter();
    sub.onDemoteToReader();
    const types = readSent(ws).map((m) => (m as { type: string }).type);
    expect(types).toContain("writer-promoted");
    expect(types).toContain("writer-demoted");
    expect(types.indexOf("writer-promoted")).toBeLessThan(types.indexOf("writer-demoted"));
  });

  // @covers FR-01.28
  it("a demoted connection's data frames are refused with read_only (existing gate)", () => {
    // The connection starts as writer; the manager's role view flips to reader once
    // ANOTHER connection's take-writer has been handled (as the real manager does).
    const pm = makePtyManager({ attachResult: { role: "writer", hadPriorWriter: false } });
    let role: "writer" | "reader" = "writer";
    pm.__mocks.getRole.mockImplementation(() => role);
    pm.__mocks.takeWriter.mockImplementation(() => {
      role = "reader";
      return "taken";
    });
    const handlers = buildWsHandlers(makeCtx({ ptyManager: pm }));
    const first = makeWs();
    const second = makeWs();
    handlers.onOpen?.({} as Event, first as never);
    handlers.onMessage?.({ data: JSON.stringify({ type: "data", payload: "before" }) } as MessageEvent, first as never);
    expect(pm.__mocks.write).toHaveBeenCalledTimes(1);
    handlers.onMessage?.({ data: TAKE } as MessageEvent, second as never); // the other tab's request
    handlers.onMessage?.({ data: JSON.stringify({ type: "data", payload: "after" }) } as MessageEvent, first as never);
    expect(pm.__mocks.write).toHaveBeenCalledTimes(1);
    expect(readSent(first).map((m) => (m as { type: string }).type)).toContain("read_only");
  });
});
