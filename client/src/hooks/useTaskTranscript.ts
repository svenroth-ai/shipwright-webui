import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getTranscript,
  type ExternalTask,
  type TranscriptChunk,
} from "../lib/externalApi";
import { accumulate, EMPTY_BUFFER, TRANSCRIPT_TAIL_BYTES, type TranscriptBuffer } from "./transcriptBuffer";

export { accumulate, extractModelName, TRANSCRIPT_TAIL_BYTES, type TranscriptBuffer } from "./transcriptBuffer";

export type TranscriptStatus =
  | "idle"
  | "polling"
  | "ok"
  | "missing"
  | "rotated"
  | "error";

export interface UseTaskTranscriptResult {
  status: TranscriptStatus;
  /** The NEWEST part of the JSONL, accumulated across polls; the wire carries
   *  only the delta (iterate-2026-07-22-…-cursor-single-walk). Bounded to about
   *  twice `TRANSCRIPT_TAIL_BYTES`, so for a large log the head is gone, see
   *  `truncated`. Whole lines only: the server cuts on line boundaries. */
  content: string;
  /** True when `content` does not start at the beginning of the file. */
  truncated: boolean;
  size: number;
  fingerprint: string | null;
  task: ExternalTask | null;
  /** Best-effort model name from the most recent `"model":"..."` in the
   *  transcript. Derived here (once per poll) so the single poller is the
   *  SOLE source — TaskDetailHeader reads it as a prop instead of mounting
   *  its own duplicate poller (campaign D15 / F22). */
  modelName: string | null;
  errorMessage: string | null;
}

/**
 * Ask for a baseline (the bounded newest part) once every N polls regardless of
 * the cursor; skipped while the fingerprint has not moved since the last one.
 *
 * The server reports `rotated` only when the transcript SHRANK
 * (`session-watcher.ts` — `sizeBytes < fromByte || sizeBytes < prevSize`), so a
 * transcript REPLACED under the same uuid by a same-or-larger one slips through
 * and its delta gets appended onto the wrong prefix. The pane then disagrees
 * with disk permanently. Before this run the 1 Hz whole-file poll repaired that
 * within a second BY ACCIDENT; the resync buys the self-healing back on purpose
 * — and it covers any other cause of divergence, including a bug in the fold.
 *
 * 60 keeps ~98 % of the saving (one baseline read a minute instead of sixty)
 * while bounding how long the pane can be wrong.
 */
export const RESYNC_EVERY_POLLS = 60;

/**
 * Sequential polling at 1s cadence. Never stacks requests: the next tick
 * is scheduled only after the previous fetch settles. Stops on unmount or
 * when the task hits a terminal state (`done`, `launch_failed`).
 *
 * Sends an incremental `fromByte` and accumulates. Before
 * iterate-2026-07-22-…-cursor-single-walk it sent 0 every tick, so the server
 * re-read, re-decoded and re-serialised the entire transcript once a second:
 * 9.19 ms / 2 725 KB per poll at this project's median, 384.68 ms / 136 MB at
 * its largest. The endpoint has accepted a cursor since day one (CLAUDE.md
 * rule 4 — stateless reads are what make that safe); nothing was missing but a
 * client that used it.
 */
export function useTaskTranscript(taskId: string | null, options: { intervalMs?: number } = {}) {
  const intervalMs = options.intervalMs ?? 1000;
  const qc = useQueryClient();
  const [result, setResult] = useState<UseTaskTranscriptResult>({
    status: "idle",
    content: "",
    truncated: false,
    size: 0,
    fingerprint: null,
    task: null,
    modelName: null,
    errorMessage: null,
  });
  const fingerprintRef = useRef<string | null>(null);
  // The accumulated transcript and its cursor, together in ONE ref so the
  // check-and-advance is a single synchronous critical section with no `await`
  // inside it. That — not the sequential timer — is what makes a duplicate or
  // late response impossible to apply twice.
  const bufRef = useRef<TranscriptBuffer>(EMPTY_BUFFER);
  /** Polls since the last baseline — see `RESYNC_EVERY_POLLS`. */
  const pollsSinceResyncRef = useRef(0);
  /** Fingerprint of the last accepted snapshot: while it has not moved the
   *  periodic resync is skipped, so an idle page downloads nothing. */
  const baselineFingerprintRef = useRef<string | null>(null);
  /** An older server process ignores `tailBytes` and answers whole: then the
   *  replacing baseline would download the whole log on every poll. */
  const serverIgnoresBoundRef = useRef(false);
  // F21 fix — the terminal-state stop condition below used to read
  // `result.task` from this effect's MOUNT-time closure (always the
  // initial `null`), so it never fired: a `done` / `launch_failed` task
  // polled forever. Track the freshest server-reported state in a ref the
  // tick can read on each iteration.
  const latestStateRef = useRef<string | null>(null);

  useEffect(() => {
    // Reset the terminal-state tracker for THIS effect run: the ref
    // outlives the effect, so a prior `done` task's state must not leak
    // into a newly-selected running task (which would stop its first
    // tick prematurely — external code review, D15). Each taskId change
    // starts from a clean "unknown" slate.
    latestStateRef.current = null;
    // A new task means a new file: the cursor and the accumulated text are
    // meaningless against it, and so is the fingerprint. Carrying the
    // fingerprint across a switch was a pre-existing defect — the server
    // compares the supplied `mtime:size` against the NEW file and reported a
    // spurious `rotated` on the first poll whenever the incoming transcript
    // was the smaller of the two.
    bufRef.current = EMPTY_BUFFER;
    fingerprintRef.current = null;
    pollsSinceResyncRef.current = 0;
    baselineFingerprintRef.current = null;
    serverIgnoresBoundRef.current = false;
    // Publish the reset, don't just perform it on the refs. Until the new
    // task's first response lands the pane would otherwise keep rendering the
    // PREVIOUS task's conversation and model name — a window that widens to
    // "indefinitely" if that first request is slow or fails. Pre-existing, but
    // AC-2 claims a reset here, and a claim the state does not honour is worse
    // than no claim (external diff review, openai).
    setResult({
      status: taskId ? "polling" : "idle",
      content: "",
      truncated: false,
      size: 0,
      fingerprint: null,
      task: null,
      modelName: null,
      errorMessage: null,
    });
    if (!taskId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      if (cancelled) return;
      try {
        // Length in string units, only ever a trigger, never a cursor.
        const overgrown = !serverIgnoresBoundRef.current && bufRef.current.content.length > 2 * TRANSCRIPT_TAIL_BYTES;
        const dueForResync =
          pollsSinceResyncRef.current >= RESYNC_EVERY_POLLS &&
          fingerprintRef.current !== baselineFingerprintRef.current;
        const response = await getTranscript(taskId, {
          fromByte: overgrown || dueForResync ? 0 : bufRef.current.cursor,
          expectFingerprint: fingerprintRef.current,
          tailBytes: TRANSCRIPT_TAIL_BYTES,
        });
        if (cancelled) return;
        // `missing` / `rotated` both empty the buffer, so the next poll is a
        // baseline anyway — only a delivered delta ages the clock.
        pollsSinceResyncRef.current =
          dueForResync || response.status !== "ok" ? 0 : pollsSinceResyncRef.current + 1;
        if (response.status === "missing") {
          bufRef.current = EMPTY_BUFFER;
          fingerprintRef.current = null;
          baselineFingerprintRef.current = null;
          setResult({
            status: "missing",
            content: "",
            truncated: false,
            size: 0,
            fingerprint: null,
            task: response.task,
            modelName: null,
            errorMessage: null,
          });
        } else if (response.status === "rotated") {
          // The file changed identity. An offset into the old one addresses
          // nothing in the new one, so the cursor and the accumulated text go
          // with the fingerprint.
          bufRef.current = EMPTY_BUFFER;
          fingerprintRef.current = null;
          baselineFingerprintRef.current = null;
          setResult((prev) => ({ ...prev, status: "rotated", task: response.task }));
        } else {
          // A cut answer proves the server honours the bound; a longer whole one that it does not.
          if (response.chunk.tail) {
            serverIgnoresBoundRef.current = false;
          } else if (response.chunk.toByte - response.chunk.fromByte > TRANSCRIPT_TAIL_BYTES) {
            serverIgnoresBoundRef.current = true;
          }
          const { next, accepted } = accumulate(bufRef.current, response.chunk, { replace: overgrown });
          bufRef.current = next;
          // A rejected chunk drops the fingerprint too, so the resync poll goes
          // out as a plain baseline read with no rotation check to misfire.
          fingerprintRef.current = accepted ? response.chunk.fingerprint : null;
          if (accepted && (response.chunk.tail || response.chunk.fromByte === 0)) {
            baselineFingerprintRef.current = response.chunk.fingerprint;
          }
          setResult({
            status: "ok",
            content: next.content,
            truncated: next.headByte > 0,
            size: response.chunk.size,
            fingerprint: fingerprintRef.current,
            task: response.task,
            modelName: next.modelName,
            errorMessage: null,
          });
        }
        // Server-side state-machine transitions ride on the transcript
        // response. Push the freshest task into TanStack's cache so
        // SessionMetadata, EditableTaskTitle, and TerminalLaunchButton
        // (all readers of useExternalTask) reflect new states without
        // needing their own refetch interval.
        if (response.task) {
          latestStateRef.current = response.task.state;
          qc.setQueryData(["external-task", response.task.taskId], response.task);
        }
      } catch (err) {
        if (cancelled) return;
        setResult((prev) => ({
          ...prev,
          status: "error",
          errorMessage: err instanceof Error ? err.message : String(err),
        }));
      }
      if (cancelled) return;
      const currentState = latestStateRef.current ?? "";
      if (currentState === "done" || currentState === "launch_failed") {
        return;
      }
      timer = setTimeout(tick, intervalMs);
    };
    void tick();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, intervalMs]);

  return result;
}

/** Helper: decide whether a given transcript chunk indicates new content vs
 *  a stable mid-polling snapshot. Useful in tests and for avoiding spurious
 *  re-renders downstream. */
export function isFreshChunk(prev: string, next: TranscriptChunk): boolean {
  return next.content !== prev;
}
