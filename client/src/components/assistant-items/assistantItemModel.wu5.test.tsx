/*
 * assistantItemModel.wu5.test.tsx — what Approve executes, the proposal kind, the answer shown in full with its hash, and
 * the consent text of an item decided in the session (wake-session WU 5, FR-01.79).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { AssistantItemView, WatcherAnswerView } from "../../lib/itemsApi";
import { ConsentLine } from "./ConsentLine";
import { WatcherItemLines } from "./WatcherItemLines";
import { answerUnverified, approveLabel, canApprove, canDecline, canDiscuss, decidedInSession, hasActions, itemChip, itemSentence, itemTitle, unavailableNote } from "./assistantItemModel";

const base: AssistantItemView = {
  itemId: "i", rev: 2, kind: "task_proposal", assistantId: "p", assistantName: "Planner", at: "2026-12-05T10:00:00Z", reason: "task proposal 'x': y",
  outputName: null, sessionTaskId: null, messageText: null, messageToName: null, work: null, decidedBy: null, consentText: null, watcher: null,
};
const w = (over: Partial<WatcherAnswerView> = {}): WatcherAnswerView => ({
  stage: "proposes", form: "answer", proposedAnswer: "x".repeat(595), why: null, question: "open", questionText: null, sessionTitle: null, answerLength: null, answerSha256: null, fullAnswer: null, ...over,
});
const watcher = (over: Partial<WatcherAnswerView> = {}, extra: Partial<AssistantItemView> = {}): AssistantItemView => ({ ...base, kind: "watcher_answer", sessionTaskId: "t", watcher: w(over), ...extra });

describe("what Approve executes", () => {
  // @covers FR-01.79
  it("each kind names its effect on the button", () => {
    expect(approveLabel(base)).toBe("Create task");
    expect(approveLabel({ ...base, kind: "message" })).toBe("Deliver message");
    expect(approveLabel({ ...base, kind: "output_approval" })).toBe("Approve output");
    expect(approveLabel({ ...base, kind: "assistant_approval" })).toBe("Approve output");
    expect(approveLabel(watcher())).toBe("Send answer");
    expect(approveLabel(watcher({ stage: "watches" }))).toBe("Approve");
    expect(approveLabel({ ...base, kind: "brake" })).toBe("Approve");
  });

  // @covers FR-01.79
  it("a task proposal takes Approve and Decline, and Discuss only with a session", () => {
    expect(canApprove(base) && canDecline(base)).toBe(true);
    expect(canDiscuss(base)).toBe(false);
    expect(itemChip(base)).toBe("assistant proposes a task");
    expect(itemTitle(base)).toBe("A new task");
    expect(itemSentence(base)).not.toBe("");
    expect(unavailableNote(base)).not.toContain("takes no Approve");
  });
});

describe("a watcher answer whose full text cannot be verified", () => {
  // @covers FR-01.79
  it("holds Approve when a length is recorded and no verified text came with it", () => {
    const held = watcher({ answerLength: 700, answerSha256: "a".repeat(64), fullAnswer: null });
    expect(answerUnverified(held)).toBe(true);
    expect(canApprove(held)).toBe(false);
    expect(unavailableNote(held)).toContain("could not be checked against the hash");
    expect(answerUnverified(watcher({ answerLength: 700, fullAnswer: "y".repeat(700) }))).toBe(false);
    expect(answerUnverified(watcher({ answerLength: null }))).toBe(false); // an older Leadwright: only the cut note
  });
});

describe("an item the operator approved in the session", () => {
  // @covers FR-01.79
  it("has no buttons and says it is being carried out", () => {
    const done = { ...base, decidedBy: "operator-turn:t-3", consentText: "yes, create it" };
    expect(decidedInSession(done)).toBe(true);
    expect(decidedInSession({ ...base, decidedBy: "you" })).toBe(false);
    expect(hasActions(done)).toBe(false);
    expect(itemChip(done)).toBe("approved in the session");
    expect(itemSentence(done)).toContain("approved in the session");
  });
});

describe("the consent line and the answer lines", () => {
  // @covers FR-01.79
  it("the consent line quotes what the operator said, says so when it was not recorded, and is absent otherwise", () => {
    const { rerender } = render(<ConsentLine item={{ ...base, decidedBy: "operator-turn:t-3", consentText: "yes, create it" }} tone="dark" testIdBase="c" />);
    expect(screen.getByTestId("c-consent").textContent).toBe('You said, in the session: "yes, create it"');
    rerender(<ConsentLine item={{ ...base, decidedBy: "operator-turn:t-3", consentText: null }} tone="light" testIdBase="c" />);
    expect(screen.getByTestId("c-consent").textContent).toContain("not recorded");
    rerender(<ConsentLine item={base} tone="dark" testIdBase="c" />);
    expect(screen.queryByTestId("c-consent")).toBeNull();
  });

  // @covers FR-01.79
  it("a long answer shows its full text, its length and its hash; a short one only the hash line", () => {
    const full = "z".repeat(800);
    const { rerender } = render(<WatcherItemLines item={watcher({ fullAnswer: full, answerLength: 800, answerSha256: "ab".repeat(32) })} tone="dark" testIdBase="w" />);
    expect(screen.getByTestId("w-full").textContent).toBe(full);
    expect(screen.getByTestId("w-hash").textContent).toBe(`Answer length 800 characters, sha256 ${"ab".repeat(32)}`);
    expect(screen.queryByTestId("w-cut")).toBeNull();
    rerender(<WatcherItemLines item={watcher({ proposedAnswer: "Yes", fullAnswer: "Yes", answerLength: 3, answerSha256: "cd".repeat(32) })} tone="dark" testIdBase="w" />);
    expect(screen.queryByTestId("w-full")).toBeNull();
    expect(screen.getByTestId("w-hash").textContent).toContain("length 3 characters");
    rerender(<WatcherItemLines item={watcher({ proposedAnswer: "Yes", answerSha256: "cd".repeat(32), answerLength: null })} tone="dark" testIdBase="w" />);
    expect(screen.getByTestId("w-hash").textContent).toContain("length unknown");
  });
});
