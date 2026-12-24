/*
 * iterate-2026-12-23-transcript-memory-bound: the page keeps only the newest
 * part of a session log. Every request carries the bound, a snapshot replaces
 * or extends the held text, and `truncated` says when the head is gone.
 *
 * `getTranscript` is mocked; fake timers drive the sequential-poll cadence.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";

import { accumulate, useTaskTranscript, TRANSCRIPT_TAIL_BYTES, RESYNC_EVERY_POLLS } from "./useTaskTranscript";
import * as externalApi from "../lib/externalApi";
import type { ExternalTask, TranscriptChunk, TranscriptResponse } from "../lib/externalApi";

vi.mock("../lib/externalApi", async (orig) => {
  const actual = await orig<typeof import("../lib/externalApi")>();
  return { ...actual, getTranscript: vi.fn() };
});
const getTranscriptMock = vi.mocked(externalApi.getTranscript);

let qc: QueryClient;
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

function wrapper({ children }: { children: ReactNode }) {
  return createElement(QueryClientProvider, { client: qc }, children);
}

const task = { taskId: "t-1", state: "active", title: "t-1" } as unknown as ExternalTask;

function chunk(fromByte: number, content: string, extra: Partial<TranscriptChunk> = {}): TranscriptChunk {
  return { fingerprint: "fp", size: fromByte + content.length, fromByte, toByte: fromByte + content.length, content, ...extra };
}
const ok = (c: TranscriptChunk): TranscriptResponse => ({ status: "ok", chunk: c, task });
const args = (n: number) => getTranscriptMock.mock.calls[n][1] as { fromByte?: number; tailBytes?: number };
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const buf = (content: string, cursor: number, headByte = 0, modelName: string | null = null) => ({ content, cursor, headByte, modelName });

// @covers FR-01.02
describe("accumulate: bounded snapshots", () => {
  it("a tail snapshot that overlaps the held text keeps the head and appends", () => {
    const { next } = accumulate(buf("a\nb\nc\n", 6), chunk(2, "b\nc\nd\n", { tail: true }));
    expect(next).toMatchObject({ content: "a\nb\nc\nd\n", headByte: 0, cursor: 8 });
  });

  it("a tail snapshot with no overlap replaces the text and marks the head as cut", () => {
    const { next } = accumulate(buf("a\nb\n", 4), chunk(100, "y\nz\n", { tail: true }));
    expect(next).toMatchObject({ content: "y\nz\n", headByte: 100, cursor: 104 });
  });

  it("a first line found mid-line in the held text is not an overlap", () => {
    const { next } = accumulate(buf("xab\n", 4), chunk(10, "ab\ncd\n", { tail: true }));
    expect(next.content).toBe("ab\ncd\n");
  });

  it("a repeated line beyond the held end is not an overlap", () => {
    const { next } = accumulate(buf("a\nmode\n", 7), chunk(5000, "mode\nz\n", { tail: true }));
    expect(next).toMatchObject({ content: "mode\nz\n", headByte: 5000 });
  });

  it("the replacing baseline does not keep the head even when it overlaps", () => {
    const { next } = accumulate(buf("a\nb\n", 4), chunk(2, "b\nc\n", { tail: true }), { replace: true });
    expect(next).toMatchObject({ content: "b\nc\n", headByte: 2 });
  });

  it("an empty tail keeps the text and rewinds the cursor", () => {
    const prev = buf("a\nb\n", 4);
    const { next, accepted } = accumulate(prev, chunk(0, "", { tail: true, size: 9000, toByte: 0 }));
    expect(next).toMatchObject({ content: "a\nb\n", cursor: 0 });
    expect(accepted).toBe(false);
  });

  it("an empty tail with nothing held marks the head as cut", () => {
    const { next } = accumulate(buf("", 0), chunk(0, "", { tail: true, size: 9000, toByte: 0 }));
    expect(next).toMatchObject({ content: "", cursor: 0, headByte: 9000 });
  });

  it("identical lines inside the overlap lose no line", () => {
    // file: a M M M z; held ends after the second M, the snapshot starts at it
    const { next } = accumulate(buf("a\nM\nM\n", 6), chunk(4, "M\nM\nz\n", { tail: true }));
    expect(next).toMatchObject({ content: "a\nM\nM\nM\nz\n", headByte: 0, cursor: 10 });
  });

  it("the overlap is measured in bytes, so text with umlauts keeps its head", () => {
    const { next } = accumulate(buf("a\nhéllo\n", 9), chunk(2, "héllo\nok\n", { tail: true, toByte: 12, size: 12 }));
    expect(next).toMatchObject({ content: "a\nhéllo\nok\n", headByte: 0, cursor: 12 });
  });

  it("many identical lines in the held text are joined at the right place without a search", () => {
    const held = "M\n".repeat(200_000);
    const started = performance.now();
    const { next } = accumulate(buf(held, held.length), chunk(held.length - 4, "M\nM\nz\n", { tail: true }));
    expect(next.content.length).toBe(held.length + 2);
    expect(next.content.endsWith("M\nM\nz\n")).toBe(true);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("an emoji in the overlap counts as four bytes", () => {
    const { next } = accumulate(buf("a\n\u{1F600}\n", 7), chunk(2, "\u{1F600}\nok\n", { tail: true, toByte: 10, size: 10 }));
    expect(next).toMatchObject({ content: "a\n\u{1F600}\nok\n", headByte: 0, cursor: 10 });
  });

  it("after one line longer than the window, the next snapshot replaces the held text and says the head is cut", () => {
    // held 4 bytes; a 5000-byte line follows (empty tail), then a small line
    const empty = accumulate(buf("a\nb\n", 4), chunk(0, "", { tail: true, size: 5004, toByte: 0 }));
    expect(empty.next).toMatchObject({ content: "a\nb\n", cursor: 0 });
    const { next } = accumulate(empty.next, chunk(5004, "c\n", { tail: true }));
    expect(next).toMatchObject({ content: "c\n", headByte: 5004, cursor: 5006 });
  });

  it("a snapshot of a replaced log is not joined onto the old head by an equal line", () => {
    const { next } = accumulate(buf("a\nmode\n", 7), chunk(1, "mode\nother\n", { tail: true }));
    expect(next).toMatchObject({ content: "mode\nother\n", headByte: 1 });
  });

  it("a cut snapshot with no model falls back to the model known before", () => {
    const { next } = accumulate(buf("a\n", 2, 0, "claude-old"), chunk(100, "y\n", { tail: true }));
    expect(next.modelName).toBe("claude-old");
  });
});

// @covers FR-01.02
describe("useTaskTranscript: the bound", () => {
  it("is carried by the first load, the delta, the resync, after a rejected chunk and after rotated", async () => {
    vi.useFakeTimers();
    let served = 0;
    getTranscriptMock.mockImplementation(async () => {
      served += 1;
      if (served === 3) return ok(chunk(999, "junk\n"));
      if (served === 5) return { status: "rotated", task, currentFingerprint: "n" };
      return ok(chunk(served === 1 || served === 4 || served === 6 ? 0 : 2 * (served - 1), "x\n", { fingerprint: `fp${served}` }));
    });
    renderHook(() => useTaskTranscript("t-bound", { intervalMs: 1000 }), { wrapper });
    await tick((RESYNC_EVERY_POLLS + 12) * 1000);
    const calls = getTranscriptMock.mock.calls.length;
    expect(calls).toBeGreaterThan(RESYNC_EVERY_POLLS);
    expect(TRANSCRIPT_TAIL_BYTES).toBeGreaterThan(0);
    for (let n = 0; n < calls; n++) expect(args(n).tailBytes).toBe(TRANSCRIPT_TAIL_BYTES);
    expect(args(3).fromByte).toBe(0); // after the rejected chunk
    expect(args(5).fromByte).toBe(0); // after rotated
  });

  it("passing twice the limit makes the next poll a replacing baseline", async () => {
    vi.useFakeTimers();
    // Each answer is exactly the bound, as a server that honours it sends at most.
    const half = "y".repeat(TRANSCRIPT_TAIL_BYTES - 1) + "\n";
    getTranscriptMock.mockResolvedValueOnce(ok(chunk(0, half)));
    getTranscriptMock.mockResolvedValueOnce(ok(chunk(half.length, half)));
    getTranscriptMock.mockResolvedValueOnce(ok(chunk(2 * half.length, half)));
    getTranscriptMock.mockResolvedValue(ok(chunk(5000, "new\n", { tail: true })));
    const { result } = renderHook(() => useTaskTranscript("t-grow", { intervalMs: 1000 }), { wrapper });
    await tick(3500);
    expect(args(2).fromByte).toBe(2 * half.length);
    expect(args(3).fromByte).toBe(0);
    expect(result.current.content).toBe("new\n");
    expect(result.current.truncated).toBe(true);
  });

  it("truncated is false for a small file and true once the head is cut", async () => {
    vi.useFakeTimers();
    getTranscriptMock.mockResolvedValueOnce(ok(chunk(0, "a\n")));
    getTranscriptMock.mockResolvedValue(ok(chunk(100, "z\n", { tail: true })));
    const { result } = renderHook(() => useTaskTranscript("t-trunc", { intervalMs: 1000 }), { wrapper });
    await tick(0);
    expect(result.current.truncated).toBe(false);
    await tick(1000);
    expect(result.current.truncated).toBe(true);
  });

  it("truncated survives rotated and a rejected chunk, and resets on missing and on a task switch", async () => {
    vi.useFakeTimers();
    getTranscriptMock.mockResolvedValueOnce(ok(chunk(100, "z\n", { tail: true })));
    getTranscriptMock.mockResolvedValueOnce(ok(chunk(999, "junk\n")));
    getTranscriptMock.mockResolvedValueOnce({ status: "rotated", task, currentFingerprint: "n" });
    getTranscriptMock.mockResolvedValueOnce({ status: "missing", task });
    getTranscriptMock.mockResolvedValue(ok(chunk(100, "z\n", { tail: true })));
    const { result, rerender } = renderHook(({ id }) => useTaskTranscript(id, { intervalMs: 1000 }), {
      wrapper,
      initialProps: { id: "t-1" },
    });
    await tick(0);
    await tick(1000);
    expect(result.current.truncated).toBe(true);
    await tick(1000);
    expect(result.current).toMatchObject({ status: "rotated", truncated: true });
    await tick(1000);
    expect(result.current.truncated).toBe(false);
    await tick(1000);
    expect(result.current.truncated).toBe(true);
    getTranscriptMock.mockImplementation(() => new Promise(() => {}));
    rerender({ id: "t-2" });
    expect(result.current.truncated).toBe(false);
  });

  it("skips the periodic resync while the fingerprint has not moved since the last baseline", async () => {
    vi.useFakeTimers();
    getTranscriptMock.mockResolvedValueOnce(ok(chunk(0, "a\n")));
    getTranscriptMock.mockResolvedValue(ok(chunk(2, "")));
    renderHook(() => useTaskTranscript("t-idle", { intervalMs: 1000 }), { wrapper });
    await tick((RESYNC_EVERY_POLLS * 3) * 1000);
    const baselines = getTranscriptMock.mock.calls.filter((c) => (c[1] as { fromByte?: number }).fromByte === 0);
    expect(baselines).toHaveLength(1);
  });

  it("a first answer without a complete line says the head is cut", async () => {
    vi.useFakeTimers();
    getTranscriptMock.mockResolvedValue(ok(chunk(0, "", { tail: true, size: 9_000_000, toByte: 0 })));
    const { result } = renderHook(() => useTaskTranscript("t-one-line", { intervalMs: 1000 }), { wrapper });
    await tick(500);
    expect(result.current.content).toBe("");
    expect(result.current.truncated).toBe(true);
  });

  it("a server that ignores the bound is not asked for the whole log on every poll", async () => {
    vi.useFakeTimers();
    const whole = "y".repeat(3 * TRANSCRIPT_TAIL_BYTES) + "\n";
    getTranscriptMock.mockResolvedValueOnce(ok(chunk(0, whole)));
    getTranscriptMock.mockResolvedValue(ok(chunk(whole.length, "")));
    renderHook(() => useTaskTranscript("t-old-server", { intervalMs: 1000 }), { wrapper });
    await tick(2500);
    expect(args(1).fromByte).toBe(whole.length);
    expect(args(2).fromByte).toBe(whole.length);
  });

  it("once a restarted server honours the bound again, the held text is brought back to it", async () => {
    vi.useFakeTimers();
    const whole = "y".repeat(3 * TRANSCRIPT_TAIL_BYTES) + "\nz\n";
    const asked: number[] = [];
    getTranscriptMock.mockImplementation(async (_id, a) => {
      const from = (a as { fromByte?: number }).fromByte ?? 0;
      asked.push(from);
      if (asked.length === 1) return ok(chunk(0, whole)); // the old server answers whole
      if (from === 0) return ok(chunk(whole.length - 2, "z\n", { tail: true, fingerprint: "fp-new" })); // the new one answers cut, overlapping the held end
      return ok(chunk(whole.length, "", { fingerprint: `fp-${asked.length}` }));
    });
    const { result } = renderHook(() => useTaskTranscript("t-restarted", { intervalMs: 1000 }), { wrapper });
    await tick((RESYNC_EVERY_POLLS + 4) * 1000);
    const resync = asked.indexOf(0, 1);
    expect(resync).toBeGreaterThan(1);
    expect(asked[resync + 1]).toBe(0); // the replacing baseline follows the first cut answer
    expect(result.current.content).toBe("z\n");
    expect(result.current.truncated).toBe(true);
  });
});
