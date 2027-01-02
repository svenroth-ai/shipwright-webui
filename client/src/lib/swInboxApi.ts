/*
 * The answers of a Shipwright 2.0 Inbox question: the server records them
 * through `sw` (server `external/inbox/_sw-answer.ts`). Resume is the task
 * page's Resume: the same route clears the stop and starts the run.
 */
import { swRefusalWords } from "./swRefusal";

export type SwInboxAction = (
  | { type: "confirm"; decisionId: string; digest: string; shown: string; fingerprint?: string }
  | { type: "answer"; decisionId: string; question: string }
  /** `run`: no stop is recorded, so the answer says that none was shown; it tells one such entry from the next. */
  | { type: "resume"; question: string; run?: string }
) & {
  /** The stop this entry was drawn from; sent back as it is. */
  stopId?: string;
};

export type SwAnswer =
  | Extract<SwInboxAction, { type: "confirm" | "resume" }>
  | (Extract<SwInboxAction, { type: "answer" }> & { answer: string });

export class SwAnswerError extends Error {
  /** `recorded`: the decision is recorded and only resuming failed, so it must not be sent again.
   *  `outcomeUnknown`: the write did not finish, so it may or may not be recorded.
   *  `stale`: another stop is open by now; the message says it all. */
  constructor(message: string, readonly status: number, readonly recorded = false, readonly outcomeUnknown = false, readonly code = "", readonly stale = false) {
    super(message);
  }
}

/** The operator guard answers these before anything runs. */
const REFUSED_BEFORE_RUN = new Set(["operator_route_unavailable", "operator_route_audit_unavailable"]);

/** True: the server may have executed the decision although the reply says otherwise (`lib/heldDecision.ts`). */
export function swErrorMayHaveRun(error: Error): boolean {
  if (!(error instanceof SwAnswerError)) return true; // a dropped connection
  if (error.outcomeUnknown) return true;
  return error.status >= 500 && !REFUSED_BEFORE_RUN.has(error.code);
}

/** Rejects with the server's own sentence, so a refusal of `sw` reads as `sw` worded it.
 *  Resolves with why no run started although the answer is recorded. */
export async function sendSwAnswer(projectId: string, changeId: string, answer: SwAnswer): Promise<string | undefined> {
  const [project, change] = [encodeURIComponent(projectId), encodeURIComponent(changeId)];
  const url = answer.type === "resume" ? `/api/external/projects/${project}/sw-changes/${change}/continue` : `/api/external/inbox/sw/${project}/${change}`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(answer.type === "resume" && answer.run ? { noStop: true } : answer),
  });
  if (r.ok) {
    const done = (await r.json().catch(() => null)) as { notice?: unknown } | null;
    return typeof done?.notice === "string" ? done.notice : undefined;
  }
  const body = (await r.json().catch(() => null)) as { error?: unknown; reason?: unknown; recorded?: unknown; outcomeUnknown?: unknown; stale?: unknown } | null;
  const reason = swRefusalWords(body?.error, body?.reason) ?? [body?.error, body?.reason].filter((v) => typeof v === "string").join(": ");
  const code = typeof body?.error === "string" ? body.error : "";
  throw new SwAnswerError(reason || `HTTP ${r.status}`, r.status, body?.recorded === true, body?.outcomeUnknown === true, code, body?.stale === true);
}
