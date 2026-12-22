/*
 * chat-session.compaction.test.ts — the compaction state and the turn clock of a chat (FR-01.86, R-6, R-8).
 * Lines have the shapes measured on CLI 2.1.353 for a manual `/compact` and for an automatic compaction.
 */
import { describe, expect, it } from "vitest";

import { parseCliLine } from "./chat-protocol.js";
import { ChatSession } from "./chat-session.js";

const status = (o: Record<string, unknown>) => parseCliLine(JSON.stringify({ type: "system", subtype: "status", ...o }));
const init = () => parseCliLine(JSON.stringify({ type: "system", subtype: "init", model: "m", permissionMode: "default", session_id: "s1" }));
const boundary = (trigger: string) => parseCliLine(JSON.stringify({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger } }));
const result = () => parseCliLine(JSON.stringify({ type: "result", subtype: "success", is_error: false, usage: {} }));

function make() {
  const t = { now: 5_000 };
  const s = new ChatSession("t1", () => t.now);
  const frames: ReturnType<ChatSession["meta"]>[] = [];
  s.subscribe((f) => { if (f.type === "status" || f.type === "snapshot") frames.push(f.meta); });
  return { s, t, frames };
}

describe("compaction state", () => {
  it("manual: set by status compacting, cleared by the status without one, also in a snapshot after a reload", () => { // @covers FR-01.86
    const { s } = make();
    s.feed(status({ status: "compacting" }));
    expect(s.meta().compacting).toBe(true);
    expect((s.snapshot() as { meta: { compacting?: boolean } }).meta.compacting).toBe(true);
    s.feed(status({ status: null, compact_result: "success" }));
    expect(s.meta().compacting).toBeUndefined();
  });

  it("automatic: compacting inside a turn, cleared by the boundary; a failed compaction clears by the next status", () => { // @covers FR-01.86
    const { s } = make();
    s.feed(init());
    s.feed(status({ status: "compacting", compact_output_chars: 0 }));
    expect(s.meta().compacting).toBe(true);
    s.feed(boundary("auto"));
    expect(s.meta().compacting).toBeUndefined();
    s.feed(status({ status: "compacting" }));
    s.feed(status({ status: null, compact_result: "failed", compact_error: "too_few_groups" }));
    expect(s.meta().compacting).toBeUndefined();
  });

  it("the status line that names the mode is read for both at once, and a result or the end clears it", () => { // @covers FR-01.86
    const { s } = make();
    s.feed(init());
    s.feed(status({ status: "compacting", permissionMode: "plan" }));
    expect(s.meta()).toMatchObject({ mode: "plan", compacting: true });
    s.feed(result());
    expect(s.meta().compacting).toBeUndefined();
    s.feed(status({ status: "compacting" }));
    s.end("process_ended");
    expect(s.meta().compacting).toBeUndefined();
  });
});

describe("the turn clock (R-8)", () => {
  it("starts with the turn, keeps its start across frames and a snapshot, and goes with the turn", () => { // @covers FR-01.86
    const { s, t } = make();
    expect(s.meta().turnStartedAt).toBeUndefined();
    s.feed(init());
    expect(s.meta()).toMatchObject({ turnStartedAt: 5_000, serverNow: 5_000 });
    t.now = 9_000;
    expect(s.meta()).toMatchObject({ turnStartedAt: 5_000, serverNow: 9_000 });
    s.feed(result());
    expect(s.meta().turnStartedAt).toBeUndefined();
  });

  it("a compaction outside a turn runs the clock too, and ends it", () => { // @covers FR-01.86
    const { s, t } = make();
    s.feed(status({ status: "compacting" }));
    expect(s.meta().turnStartedAt).toBe(5_000);
    t.now = 8_000;
    s.feed(status({ status: null }));
    expect(s.meta().turnStartedAt).toBeUndefined();
  });

  it("the process ending stops it", () => { // @covers FR-01.86
    const { s } = make();
    s.feed(init());
    s.end("process_ended");
    expect(s.meta().turnStartedAt).toBeUndefined();
  });
});
