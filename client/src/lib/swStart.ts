/** "New change" of a Shipwright 2.0 project: the server runs `sw start` and `sw loop`. */
export async function startSwChange(
  projectId: string,
  change: { title: string; description: string; client: "claude" | "codex"; mode: "autonomous" | "guided"; findingId?: string },
): Promise<{ changeId: string; taskId: string }> {
  const res = await fetch(`/api/external/projects/${encodeURIComponent(projectId)}/sw-changes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
  const answer = (await res.json().catch(() => null)) as { changeId?: string; taskId?: string; error?: string } | null;
  if (!res.ok || !answer?.taskId || !answer.changeId) throw new Error(answer?.error ?? `HTTP ${res.status}`);
  return { changeId: answer.changeId, taskId: answer.taskId };
}

/** "Resume" on a 2.0 task page: the server resumes a stop if there is one and starts a new `sw loop`. */
export async function continueSwChange(projectId: string, changeId: string): Promise<void> {
  const res = await fetch(`/api/external/projects/${encodeURIComponent(projectId)}/sw-changes/${encodeURIComponent(changeId)}/continue`, {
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
