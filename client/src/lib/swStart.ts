/** "New change" of a Shipwright 2.0 project: the server runs `sw start` and `sw loop`. */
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

const changesUrl = (projectId: string) => `/api/external/projects/${encodeURIComponent(projectId)}/sw-changes`;

async function postStart(projectId: string, body: SwStartBody | { draftTaskId: string }): Promise<{ changeId: string; taskId: string }> {
  const res = await fetch(changesUrl(projectId), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const answer = (await res.json().catch(() => null)) as { changeId?: string; taskId?: string; error?: string } | null;
  if (!res.ok || !answer?.taskId || !answer.changeId) throw new SwStartError(answer?.error ?? `HTTP ${res.status}`, answer?.taskId);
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
export async function continueSwChange(projectId: string, changeId: string): Promise<void> {
  const res = await fetch(`${changesUrl(projectId)}/${encodeURIComponent(changeId)}/continue`, {
    method: "POST",
  });
  if (res.ok) return;
  const answer = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new Error(answer?.error ?? `HTTP ${res.status}`);
}

/** "Stop run": `sw` finishes the current step and holds. Resolves with sw's sentence. */
export async function stopSwRun(projectId: string, changeId: string): Promise<string> {
  const res = await fetch(`/api/external/projects/${encodeURIComponent(projectId)}/sw-changes/${encodeURIComponent(changeId)}/stop`, {
    method: "POST",
  });
  const answer = (await res.json().catch(() => null)) as { message?: string | null; error?: string } | null;
  if (!res.ok) throw new Error(answer?.error ?? `HTTP ${res.status}`);
  return answer?.message ?? "The stop is recorded.";
}
