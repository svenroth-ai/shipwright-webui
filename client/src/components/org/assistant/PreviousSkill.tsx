import { useMutation, useQueryClient } from "@tanstack/react-query";
import { assistantKeys, type AssistantPageView } from "../../../lib/assistantApi";
import { learningKeys } from "../../../lib/learningsApi";
import { previousVersion } from "../../../lib/skillCreatorApi";

export function PreviousSkill({ view }: { view: AssistantPageView }) {
  const cache = useQueryClient();
  const check = useMutation({
    mutationFn: (restore: boolean) => previousVersion(view.id, view.skill, view.rev, restore),
    retry: false,
    onSuccess: async (_, restored) => {
      if (restored) await Promise.all([
        ...[assistantKeys.page, assistantKeys.skill, assistantKeys.overview, learningKeys.all].map(key =>
          cache.invalidateQueries({ queryKey: key(view.id) })),
        cache.invalidateQueries({ queryKey: learningKeys.reminders }),
        cache.invalidateQueries({ queryKey: ["skill-creator-resume"] }),
      ]);
    },
  });
  return <details>
    <summary>Previous skill version</summary>
    {check.isError && <p role="alert">Could not verify this version. Refresh the assistant before retrying.</p>}
    {check.data?.previous === null && <p>No previous version was recorded for this skill.</p>}
    {check.data?.previous && !check.variables ? <>
      <p>Replace {view.skill} with {check.data.previous} for new sessions? Both versions stay saved.</p>
      <button type="button" className="btn-outline" disabled={check.isPending} onClick={() => check.mutate(true)}>Restore {check.data.previous}</button>
    </> : <button type="button" className="btn-outline" disabled={check.isPending} onClick={() => check.mutate(false)}>Check previous version</button>}
  </details>;
}
