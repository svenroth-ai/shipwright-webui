/*
 * task-assistant-work.ts — the `assistantWork` record of a task card the
 * assistant work route started (FR-01.82). Such a card is an ORDINARY project
 * task (no claim, no lead task kind, no assistant session record); this record
 * only says who asked for it and which server runs its process, for once-only
 * starts, the running limits and "Done ends the session".
 *
 * `spawnedAt` is written after the process exists: a row without it was never
 * started (a crash in between). `endedAt` is written when that process exits.
 * Lives in its own module so the grandfathered sdk-sessions-store stays within
 * its bloat ceiling. A malformed record is absent (the store's soft-drop rule).
 */

export type AssistantWorkKind = "iterate" | "campaign" | "fix";

export interface AssistantWorkRecord {
  assistant: string;
  requestId: string;
  itemId?: string;
  kind: AssistantWorkKind;
  /** The project folder the session started in (real path). */
  project: string;
  /** sha256 of kind, project folder and command. */
  sha256: string;
  campaign?: string;
  triageId?: string;
  startedAt: string;
  spawnedAt?: string;
  endedAt?: string;
  /** The server process that runs the session. */
  owner: { pid: number; instance: string };
}

export interface TaskAssistantWorkFields {
  assistantWork?: AssistantWorkRecord;
}

const text = (v: unknown): v is string => typeof v === "string" && v !== "";

export function readTaskAssistantWork(src: Record<string, unknown>): TaskAssistantWorkFields {
  const r = src.assistantWork;
  if (typeof r !== "object" || r === null || Array.isArray(r)) return {};
  const v = r as Record<string, unknown>;
  const owner = v.owner as Record<string, unknown> | null | undefined;
  if (!text(v.assistant) || !text(v.requestId) || !text(v.project) || !text(v.sha256) || !text(v.startedAt)) return {};
  if (v.kind !== "iterate" && v.kind !== "campaign" && v.kind !== "fix") return {};
  if (typeof owner !== "object" || owner === null || !Number.isInteger(owner.pid) || !text(owner.instance)) return {};
  const record: AssistantWorkRecord = {
    assistant: v.assistant,
    requestId: v.requestId,
    kind: v.kind,
    project: v.project,
    sha256: v.sha256,
    startedAt: v.startedAt,
    owner: { pid: owner.pid as number, instance: owner.instance },
  };
  for (const key of ["itemId", "campaign", "triageId", "spawnedAt", "endedAt"] as const) {
    const value = v[key];
    if (text(value)) record[key] = value;
  }
  return { assistantWork: record };
}
