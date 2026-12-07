/*
 * watcherPlacement.test.ts — where the Inbox puts a watcher's proposed answer (assistant-sessions WU 12 rework, FR-01.71):
 * under its session's only awaiting row, or plain in the task's project group; answered ones not at all.
 */
import { describe, expect, it } from "vitest";

import type { AskToolInboxItem, ExternalTask, InboxItem } from "../../lib/externalApi";
import type { AssistantItemView, WatcherAnswerView } from "../../lib/itemsApi";
import { UNASSIGNED_PROJECT_ID } from "../../lib/projectIds";
import type { Project } from "../../types";
import type { ProjectGroup } from "./types";
import { inboxListed, isWatcherItem, placeWatcherItems, rowIdentity, watchersShownUnder, withWatcherCounts } from "./watcherPlacement";

const ask = (over: Partial<AskToolInboxItem> = {}): AskToolInboxItem => ({
  kind: "ask_tool",
  taskId: "task-7",
  sessionUuid: "sess-7",
  taskTitle: "Weekly plan",
  toolUseId: "tu-7",
  toolName: "AskUserQuestion",
  input: { questions: [{ question: "Keep the flag?" }] },
  bestEffort: true,
  ...over,
});

const task = (over: Partial<ExternalTask> = {}): ExternalTask =>
  ({ taskId: "task-7", sessionUuid: "sess-7", cwd: "/tmp", pluginDirs: [], title: "Weekly plan", projectId: "proj-a", state: "active", createdAt: "2026-12-03T09:00:00Z", inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 }, ...over }) as ExternalTask;

const project = { id: "proj-a", name: "Project A", path: "/tmp/a", profile: "generic", status: "active", lastActive: "2026-12-03T09:00:00Z", createdAt: "2026-12-03T09:00:00Z" } as Project;

const w = (over: Partial<WatcherAnswerView> = {}): WatcherAnswerView => ({ stage: "acts", form: "answer", proposedAnswer: "Keep it.", why: null, question: "open", questionText: null, sessionTitle: "Weekly plan", answerLength: null, answerSha256: null, fullAnswer: null, ...over });
const item = (over: Partial<AssistantItemView> = {}, watcher: Partial<WatcherAnswerView> = {}): AssistantItemView => ({
  itemId: "item-w",
  rev: 1,
  kind: "watcher_answer",
  assistantId: "watcher",
  assistantName: "Campaign assistant",
  at: "2026-12-03T10:00:00Z",
  reason: null,
  outputName: null,
  sessionTaskId: "task-7",
  messageText: null,
  messageToName: null,
  work: null, decidedBy: null,
  consentText: null,
  watcher: w(watcher),
  ...over,
});

const group = (items: InboxItem[], projectId = "proj-a"): ProjectGroup => ({
  projectId,
  projectName: "Project A",
  project,
  sessions: [{ sessionUuid: "sess-7", taskId: "task-7", taskTitle: "Weekly plan", items }],
  totalItems: items.length,
});

const tasks = (...t: ExternalTask[]) => new Map(t.map((x) => [x.taskId, x] as const));
const projects = new Map([["proj-a", project]]);

describe("watcherPlacement (WU 12 rework)", () => {
  // @covers FR-01.71
  it("pairs an open proposal under the only awaiting row of the task's current session", () => {
    const out = placeWatcherItems([group([ask()])], [item()], tasks(task()), projects);
    expect(out).toHaveLength(1);
    expect(out[0].watchers).toEqual([{ item: item(), pairedWith: { sessionUuid: "sess-7", anchorKey: "tu-7", rowId: "inbox-q-sess-7-tu-7", question: rowIdentity("sess-7", ask()) } }]);
    expect(out[0].totalItems).toBe(2);
  });

  // @covers FR-01.71
  it("does not change the groups it is given", () => {
    const input = [group([ask()])];
    placeWatcherItems(input, [item()], tasks(task()), projects);
    expect(input[0].watchers).toBeUndefined();
    expect(input[0].totalItems).toBe(1);
  });

  // @covers FR-01.71
  it("an answered proposal is not listed and not placed", () => {
    expect(inboxListed(item({}, { question: "gone" }))).toBe(false);
    expect(inboxListed(item())).toBe(true);
    expect(inboxListed({ ...item(), kind: "output_approval", watcher: null })).toBe(true);
    const out = placeWatcherItems([group([ask()])], [item({}, { question: "gone" })], tasks(task()), projects);
    expect(out[0].watchers).toBeUndefined();
  });

  // @covers FR-01.71
  it("a session row that is only a notice takes no pair: the proposal is plain in the task's project group", () => {
    const notice: InboxItem = { kind: "assistant_session", taskId: "task-7", sessionUuid: "sess-7", taskTitle: "Weekly plan", noticeKind: "idle", assistant: "x", at: "2026-12-03T10:00:00Z", resumable: false } as InboxItem;
    const out = placeWatcherItems([group([notice])], [item()], tasks(task()), projects);
    expect(out[0].watchers?.[0].pairedWith).toBeNull();
  });

  // @covers FR-01.71
  it("two awaiting rows in one session are ambiguous: plain", () => {
    const out = placeWatcherItems([group([ask(), ask({ toolUseId: "tu-8" })])], [item()], tasks(task()), projects);
    expect(out[0].watchers?.[0].pairedWith).toBeNull();
  });

  // @covers FR-01.71
  it("pairs with the task's CURRENT session, not another session of the same task", () => {
    const old: ProjectGroup = { ...group([ask({ sessionUuid: "sess-old", toolUseId: "tu-old" })]), sessions: [{ sessionUuid: "sess-old", taskId: "task-7", taskTitle: "Weekly plan", items: [ask({ sessionUuid: "sess-old", toolUseId: "tu-old" })] }] };
    const out = placeWatcherItems([old], [item()], tasks(task()), projects);
    expect(out[0].watchers?.[0].pairedWith).toBeNull();
  });

  // @covers FR-01.71
  it("a menu question the server read that is not the row's question: plain, not its answer", () => {
    const out = placeWatcherItems([group([ask()])], [item({}, { questionText: "Another question?" })], tasks(task()), projects);
    expect(out[0].watchers?.[0].pairedWith).toBeNull();
    const same = placeWatcherItems([group([ask()])], [item({}, { questionText: "Keep the flag?" })], tasks(task()), projects);
    expect(same[0].watchers?.[0].pairedWith).not.toBeNull();
  });

  // @covers FR-01.71
  it("a row identity tells two questions apart under one task-named key", () => {
    const tp = (promptText: string): InboxItem => ({ kind: "terminal_prompt", taskId: "task-7", sessionUuid: "sess-7", taskTitle: "Weekly plan", promptText, bestEffort: true }) as InboxItem;
    expect(rowIdentity("sess-7", tp("Continue A?"))).not.toBe(rowIdentity("sess-7", tp("Continue B?")));
  });

  // @covers FR-01.71
  it("a question the server could not read (unknown) is shown plain, never under a question it may not answer", () => {
    const out = placeWatcherItems([group([ask()])], [item({}, { question: "unknown" })], tasks(task()), projects);
    expect(out[0].watchers?.[0].pairedWith).toBeNull();
  });

  // @covers FR-01.71
  it("no session row: a plain row in the task's project group, which is created when missing", () => {
    const out = placeWatcherItems([], [item()], tasks(task()), projects);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ projectId: "proj-a", projectName: "Project A", sessions: [], totalItems: 1 });
    expect(out[0].watchers?.[0].pairedWith).toBeNull();
  });

  // @covers FR-01.71
  it("a task not on the board: the Unassigned group (paired only when exactly one session group of that task is shown)", () => {
    const plain = placeWatcherItems([], [item()], tasks(), projects);
    expect(plain[0]).toMatchObject({ projectId: UNASSIGNED_PROJECT_ID, projectName: "Unassigned" });
    const paired = placeWatcherItems([group([ask()])], [item()], tasks(), projects);
    expect(paired[0].watchers?.[0].pairedWith?.anchorKey).toBe("tu-7");
  });

  // @covers FR-01.71
  it("several proposals keep their age order; filters and counts", () => {
    const later = item({ itemId: "item-b", at: "2026-12-03T11:00:00Z" });
    const out = placeWatcherItems([group([ask()])], [later, item()], tasks(task()), projects);
    expect(out[0].watchers?.map((x) => x.item.itemId)).toEqual(["item-w", "item-b"]);
    expect(isWatcherItem(item())).toBe(true);
    expect(["all", "awaiting", "notices", "reminders", "parked"].map((f) => watchersShownUnder(f as never))).toEqual([true, true, false, false, false]);
    expect(withWatcherCounts({ all: 1, awaiting: 1, notices: 0, reminders: 0, parked: 0 }, 2)).toEqual({ all: 3, awaiting: 3, notices: 0, reminders: 0, parked: 0 });
  });
});
