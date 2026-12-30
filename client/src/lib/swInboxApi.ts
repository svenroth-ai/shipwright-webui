/*
 * The answers of a Shipwright 2.0 Inbox question: the server records them
 * through `sw` (server `external/inbox/_sw-answer.ts`).
 */
export type SwInboxAction =
  | { type: "confirm"; decisionId: string; digest: string }
  | { type: "answer"; decisionId: string; question: string };

export type SwAnswer = Extract<SwInboxAction, { type: "confirm" }> | (Extract<SwInboxAction, { type: "answer" }> & { answer: string });

/** Rejects with the server's own sentence, so a refusal of `sw` reads as `sw` worded it. */
export async function sendSwAnswer(projectId: string, changeId: string, answer: SwAnswer): Promise<void> {
  const r = await fetch(`/api/external/inbox/sw/${encodeURIComponent(projectId)}/${encodeURIComponent(changeId)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(answer),
  });
  if (r.ok) return;
  const body = (await r.json().catch(() => null)) as { error?: unknown; reason?: unknown } | null;
  const reason = [body?.error, body?.reason].filter((v) => typeof v === "string").join(": ");
  throw new Error(reason || `HTTP ${r.status}`);
}
