/** "New change" of a Shipwright 2.0 project: the server runs `sw start` and `sw loop`. */
import { swRefusalWords } from "./swRefusal";

export interface SwBoardFields {
  priority?: "P0" | "P1" | "P2" | "P3";
  domain?: string;
  tags?: string[];
  blockedBy?: string[];
}

export interface SwStartBody {
  title: string;
  description: string;
  client: "claude" | "codex";
  mode: "autonomous" | "guided";
  /** "Bug fix": the server runs `sw start --fix`. */
  fix?: boolean;
  /** "Re-open": the server runs `sw start --reopens`. */
  reopens?: string;
  /** Board order only; the server keeps them and `sw` never sees them. */
  board?: SwBoardFields;
  /** "Fix now": the server keeps which change the finding became. */
  findingId?: string;
}

/** A failed start. `taskId` is set when the change exists nevertheless and took the draft's place. */
export class SwStartError extends Error {
  constructor(message: string, readonly taskId?: string) {
    super(message);
  }
}

interface Refusal { error?: string; reason?: string }

/** The server's sentence; the guard's code is put in words. */
const saidBy = (res: Response, answer: Refusal | null): string =>
  swRefusalWords(answer?.error, answer?.reason) ?? answer?.error ?? `HTTP ${res.status}`;

const changesUrl = (projectId: string) => `/api/external/projects/${encodeURIComponent(projectId)}/sw-changes`;

async function postStart(projectId: string, body: SwStartBody | { draftTaskId: string }): Promise<{ changeId: string; taskId: string }> {
  const res = await fetch(changesUrl(projectId), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const answer = (await res.json().catch(() => null)) as (Refusal & { changeId?: string; taskId?: string }) | null;
  if (!res.ok || !answer?.taskId || !answer.changeId) throw new SwStartError(saidBy(res, answer), answer?.taskId);
  return { changeId: answer.changeId, taskId: answer.taskId };
}

export const startSwChange = (projectId: string, change: SwStartBody) => postStart(projectId, change);

/** Launch of a saved draft: the server reads title, description, mode and client from the draft. */
export const startSwDraft = (projectId: string, draftTaskId: string) => postStart(projectId, { draftTaskId });

/** The command the start will run, as text; runs nothing. */
export async function previewSwStart(projectId: string, change: SwStartBody): Promise<string> {
  const res = await fetch(`${changesUrl(projectId)}/preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
  const answer = (await res.json().catch(() => null)) as { command?: string } | null;
  if (!res.ok || !answer?.command) throw new Error(`HTTP ${res.status}`);
  return answer.command;
}

/** "Resume" on a 2.0 task page: the server resumes a stop if there is one and starts a new `sw loop`. */
export async function continueSwChange(projectId: string, changeId: string, stopId?: string, noStop?: boolean): Promise<void> {
  const shown = stopId ? { stopId } : noStop ? { noStop } : null;
  const res = await fetch(`${changesUrl(projectId)}/${encodeURIComponent(changeId)}/continue`, {
    method: "POST",
    // The stop that was on screen, or that none was; where neither is known the request is the one it always was.
    ...(shown ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(shown) } : {}),
  });
  if (res.ok) return;
  throw new Error(saidBy(res, (await res.json().catch(() => null)) as Refusal | null));
}

/** "Start campaign" of a 2.0 project: `sw campaign`, for the members that are shown. */
export async function startSwCampaign(projectId: string, campaignId: string, members: string[]): Promise<void> {
  const res = await fetch(`/api/external/projects/${encodeURIComponent(projectId)}/sw-campaigns/${encodeURIComponent(campaignId)}/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ members }),
  });
  if (res.ok) return;
  throw new Error(saidBy(res, (await res.json().catch(() => null)) as Refusal | null));
}

/** "Read again": one fresh status of the change; nothing is written. */
export async function readSwChange(projectId: string, changeId: string): Promise<void> {
  const res = await fetch(`/api/external/projects/${encodeURIComponent(projectId)}/sw-changes/${encodeURIComponent(changeId)}/read`, {
    method: "POST",
  });
  if (res.ok) return;
  throw new Error(saidBy(res, (await res.json().catch(() => null)) as Refusal | null));
}

/** "Stop run": `sw` finishes the current step and holds. Resolves with sw's sentence. */
export async function stopSwRun(projectId: string, changeId: string): Promise<string> {
  const res = await fetch(`/api/external/projects/${encodeURIComponent(projectId)}/sw-changes/${encodeURIComponent(changeId)}/stop`, {
    method: "POST",
  });
  const answer = (await res.json().catch(() => null)) as (Refusal & { message?: string | null }) | null;
  if (!res.ok) throw new Error(saidBy(res, answer));
  return answer?.message ?? "The stop is recorded.";
}
