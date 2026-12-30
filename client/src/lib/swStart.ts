/** "New change" of a Shipwright 2.0 project: the server runs `sw start` and `sw loop`. */
export async function startSwChange(
  projectId: string,
  change: { title: string; description: string; client: "claude" | "codex"; mode: "autonomous" | "guided" },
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
