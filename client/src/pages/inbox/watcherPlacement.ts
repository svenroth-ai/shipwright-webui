/*
 * watcherPlacement — where the Inbox shows a watcher's proposed answer (Leadwright item kind `watcher_answer`,
 * assistant-sessions WU 12 rework, mockup 01-inbox `ax-pair`). Pure.
 *
 *   - An item whose question is answered (`watcher.question === "gone"`: answered in the terminal, the turn moved, or
 *     the session is done) is not listed in the Inbox at all. An item the assistant answered after Approve is no longer
 *     an open Leadwright item, so the list never has it.
 *   - Paired: only an item whose question the server read as still open (`question === "open"`; `unknown`, e.g. a
 *     transcript that could not be read or a session past the server's per-request read budget, may answer an earlier
 *     turn, so it is shown plain and keeps its buttons), directly under the ONE awaiting row of the watched session, in
 *     that session's project group. The watched
 *     session is the task's current session (`ExternalTask.sessionUuid`, the session the server's question check reads);
 *     when the task is not on the board, a task with exactly one session group in the Inbox. The anchor is that session's
 *     only awaiting row (a question the operator answers); with none or several the pairing would be a guess, so the
 *     item is shown plain.
 *   - Plain: a row of its own at the end of the task's project group (Unassigned when the task is unknown); the group is
 *     created when the project has no other entry.
 *
 * Placement runs on every render over the two reads as they are now. The Inbox polls every 3 s and the items every
 * 30 s, so a session row can leave before its proposal does: the page then reads the items again at once
 * (`InboxPage`), and until that read lands the proposal is shown plain.
 */
import type { ExternalTask, InboxItem } from "../../lib/externalApi";
import type { AssistantItemView } from "../../lib/itemsApi";
import { UNASSIGNED_PROJECT_ID } from "../../lib/projectIds";
import type { Project } from "../../types";
import { inboxItemKey, inboxRowId } from "./InboxCard";
import { inboxRowModel, type InboxFilter } from "./inboxRowModel";
import type { PlacedWatcher, ProjectGroup } from "./types";

export const isWatcherItem = (item: AssistantItemView): boolean => item.kind === "watcher_answer";

/** False for a watcher item whose question was answered: the Inbox does not list it (and does not count it). */
export const inboxListed = (item: AssistantItemView): boolean => !(isWatcherItem(item) && item.watcher?.question === "gone");

/** Watcher items answer a question that waits for a reply: they show under Open and Awaiting reply only. */
export const watchersShownUnder = (filter: InboxFilter): boolean => filter === "all" || filter === "awaiting";

/** The filter chips with the listed watcher items counted under Open and Awaiting reply. */
export function withWatcherCounts(counts: Record<InboxFilter, number>, watchers: number): Record<InboxFilter, number> {
  return { ...counts, all: counts.all + watchers, awaiting: counts.awaiting + watchers };
}

/**
 * A question row's identity: its session, its key and its question text. Some keys name only the task (a terminal
 * prompt, a phase gate, a lead question), so the next question of the same session keeps the key; the text tells them apart.
 */
export const rowIdentity = (sessionUuid: string, row: InboxItem): string => `${sessionUuid}\n${inboxItemKey(row)}\n${inboxRowModel(row).text}`;

/** Groups that only a late watcher created go last: the saved project order is not applied to them for this mount. */
export function lateGroupsLast<G extends { projectId: string }>(groups: readonly G[], known: ReadonlySet<string>): G[] {
  return [...groups.filter((g) => known.has(g.projectId)), ...groups.filter((g) => !known.has(g.projectId))];
}

/** A menu question the server read (`watcher.questionText`) that is not the row's own question: the proposal is not its answer. */
function otherQuestion(item: AssistantItemView, row: InboxItem): boolean {
  const asked = item.watcher?.questionText ?? null;
  return asked !== null && row.kind === "ask_tool" && !inboxRowModel(row).text.trim().startsWith(asked);
}

const byAt = (a: AssistantItemView, b: AssistantItemView): number => a.at.localeCompare(b.at) || a.itemId.localeCompare(b.itemId);

/** The session uuid the item watches, when it can be told without guessing. */
function watchedSession(item: AssistantItemView, groups: readonly ProjectGroup[], tasksById: ReadonlyMap<string, ExternalTask>): string | null {
  const taskId = item.sessionTaskId;
  if (taskId === null) return null;
  const task = tasksById.get(taskId);
  if (task !== undefined) return task.sessionUuid ?? null;
  const sessions = groups.flatMap((g) => g.sessions).filter((s) => s.taskId === taskId);
  return sessions.length === 1 ? sessions[0].sessionUuid : null;
}

/**
 * Puts each listed watcher item into the groups (already filtered by the page): paired under its session's only
 * awaiting row when that row is shown, otherwise plain in the task's project group. Returns new group objects; the
 * input is not changed.
 */
export function placeWatcherItems(
  groups: readonly ProjectGroup[],
  watchers: readonly AssistantItemView[],
  tasksById: ReadonlyMap<string, ExternalTask>,
  projectsById: ReadonlyMap<string, Project>,
  /** Items shown plain whatever their pairing (their question row changed since the items were read; `InboxPage`). */
  holdPlain: ReadonlySet<string> = new Set(),
): ProjectGroup[] {
  const out = groups.map((g) => ({ ...g }));
  if (watchers.length === 0) return out;
  const byId = new Map(out.map((g) => [g.projectId, g] as const));
  const add = (g: ProjectGroup, placed: PlacedWatcher): void => {
    g.watchers = [...(g.watchers ?? []), placed];
    g.totalItems += 1;
  };
  for (const item of [...watchers].filter(inboxListed).sort(byAt)) {
    const sessionUuid = item.watcher?.question === "open" && !holdPlain.has(item.itemId) ? watchedSession(item, out, tasksById) : null;
    let paired = false;
    if (sessionUuid !== null) {
      for (const g of out) {
        const sg = g.sessions.find((s) => s.sessionUuid === sessionUuid);
        if (sg === undefined) continue;
        const awaiting = sg.items.filter((i) => inboxRowModel(i).filter === "awaiting");
        if (awaiting.length === 1 && !otherQuestion(item, awaiting[0])) {
          const anchorKey = inboxItemKey(awaiting[0]);
          add(g, { item, pairedWith: { sessionUuid, anchorKey, rowId: inboxRowId(sessionUuid, anchorKey), question: rowIdentity(sessionUuid, awaiting[0]) } });
          paired = true;
        }
        break;
      }
    }
    if (paired) continue;
    const task = item.sessionTaskId === null ? undefined : tasksById.get(item.sessionTaskId);
    const projectId = task !== undefined && task.projectId !== UNASSIGNED_PROJECT_ID ? task.projectId : UNASSIGNED_PROJECT_ID;
    let g = byId.get(projectId);
    if (g === undefined) {
      const project = projectId === UNASSIGNED_PROJECT_ID ? undefined : projectsById.get(projectId);
      g = { projectId, projectName: project?.name ?? "Unassigned", project, sessions: [], totalItems: 0 };
      byId.set(projectId, g);
      out.push(g);
    }
    add(g, { item, pairedWith: null });
  }
  return out;
}
