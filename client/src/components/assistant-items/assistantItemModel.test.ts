/*
 * assistantItemModel.test.ts — the rules and words behind an assistant item (assistant-sessions WU 12): a watcher's
 * item is decidable and says what Approve does; a held message that was not read keeps Approve off whatever the field
 * holds (WU 7 3f-bis, fail closed).
 */
import { describe, expect, it } from "vitest";

import type { AssistantItemView, WatcherAnswerView } from "../../lib/itemsApi";
import { canApprove, canDecline, hasActions, itemChip, itemSentence, itemTitle, messageUnreadable, unavailableNote, watcherSituation } from "./assistantItemModel";

const base: AssistantItemView = {
  itemId: "i",
  rev: 1,
  kind: "watcher_answer",
  assistantId: "w",
  assistantName: "Watcher",
  at: "2026-12-03T10:00:00Z",
  reason: null,
  outputName: null,
  sessionTaskId: "t",
  messageText: null,
  messageToName: null,
  work: null, decidedBy: null,
  consentText: null,
  watcher: null,
};
const w = (over: Partial<WatcherAnswerView> = {}): WatcherAnswerView => ({ stage: "acts", form: "answer", proposedAnswer: "Yes", why: null, question: "open", questionText: null, sessionTitle: null, answerLength: null, answerSha256: null, fullAnswer: null, ...over });
const item = (over: Partial<WatcherAnswerView> | null, extra: Partial<AssistantItemView> = {}): AssistantItemView => ({ ...base, watcher: over === null ? null : w(over), ...extra });

describe("watcher items", () => {
  // @covers FR-01.71
  it("take Approve and Decline (Leadwright's item approve|decline decide a watcher_answer)", () => {
    expect(canApprove(item({}))).toBe(true);
    expect(canDecline(item({}))).toBe(true);
  });

  // @covers FR-01.71
  it("are told apart by what Approve does: gone, notice, stuck (not acting or no record), sends", () => {
    expect(watcherSituation(item({ question: "gone" }))).toBe("gone");
    expect(watcherSituation(item({ form: "notice", proposedAnswer: null }))).toBe("notice");
    expect(watcherSituation(item({ stage: "proposes" }))).toBe("sends"); // WU 5: a proposing watcher sends once Approve is given
    expect(watcherSituation(item({ stage: "watches" }))).toBe("stuck");
    expect(watcherSituation(item({ stage: null }))).toBe("stuck");
    expect(watcherSituation(item({ stage: "acts" }))).toBe("sends");
    expect(watcherSituation(item({ stage: "acts", question: "unknown" }))).toBe("sends"); // not readable: the buttons stay
    expect(watcherSituation(item(null))).toBeNull(); // an older server sends no `watcher`
    expect(watcherSituation({ ...base, kind: "output_approval", watcher: w() })).toBeNull();
  });

  // @covers FR-01.71
  it("a gone question has no actions; every other situation keeps them", () => {
    expect(hasActions(item({ question: "gone" }))).toBe(false);
    for (const over of [{}, { stage: "proposes" as const }, { form: "notice" as const }, { question: "unknown" as const }]) expect(hasActions(item(over))).toBe(true);
    expect(hasActions({ ...base, kind: "output_approval" })).toBe(true);
  });

  // @covers FR-01.71
  it("say up front that Approve sends only if the watcher then acts, name its stage, and point at Decline", () => {
    const note = unavailableNote(item({ stage: "watches" }));
    expect(note).toMatch(/^Approving sends this answer only if this assistant is the session.s current watcher, active and in stage Proposes or Acts, when it next runs \(it is in watches now\); otherwise a notice follows\./);
    expect(note).toContain("Answer in the terminal (Discuss opens the session), or Decline to close this entry without sending");
    expect(note).not.toContain("does not send");
    expect(unavailableNote(item({ stage: null }))).not.toContain("is in null");
    expect(unavailableNote(item({ stage: "acts" }))).toBeNull();
  });

  // @covers FR-01.71
  it("a notice says it is a notice, with Leadwright's reason left to the row", () => {
    expect(unavailableNote(item({ form: "notice", proposedAnswer: null }))).toContain("a notice, not an answer waiting to be sent: Approve only closes it");
    expect(itemChip(item({ form: "notice", proposedAnswer: null }))).toBe("not sent");
    expect(itemTitle(item({ form: "notice", proposedAnswer: null }))).not.toContain("Proposed");
    expect(itemSentence(item({ form: "notice", proposedAnswer: null }))).toBe("could not send its answer to a session it watches.");
  });

  // @covers FR-01.71
  it("a proposal's title is Proposed: <answer>; one without a readable answer still reads as a proposal", () => {
    expect(itemTitle(item({ proposedAnswer: "Keep it one release." }))).toBe("Proposed: Keep it one release.");
    expect(itemTitle(item({ proposedAnswer: null }))).toBe("Proposed: an answer to a session it watches");
    expect(itemChip(item({}))).toBe("watcher proposes");
    expect(itemTitle(item({ question: "gone" }))).toBe("Already answered in the terminal, nothing sent");
    expect(itemChip(item({ question: "gone" }))).toBe("already answered");
  });
});

describe("a held message that was not read", () => {
  const message = (messageText: unknown): AssistantItemView => ({ ...base, kind: "message", watcher: null, messageToName: "Marketing", messageText: messageText as string | null });

  // @covers FR-01.71
  it("keeps Approve off for null, a missing field, an empty string and any non-string (fail closed)", () => {
    for (const text of [null, undefined, "", 7, {}]) {
      expect(messageUnreadable(message(text)), String(text)).toBe(true);
      expect(canApprove(message(text)), String(text)).toBe(false);
    }
    expect(canApprove(message("Can we publish?"))).toBe(true);
  });
});
