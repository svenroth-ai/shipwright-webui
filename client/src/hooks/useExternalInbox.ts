import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  dismissInboxItem,
  listInbox,
  type ExternalTask,
  type InboxItem,
} from "../lib/externalApi";
import { answerLeadQuestion } from "../lib/leadQuestionApi";
import { dropDraft } from "../lib/useDraft";
import { INBOX_QUERY_KEY as KEY } from "./inboxQueryKey";

export function useExternalInbox() {
  return useQuery<InboxItem[]>({
    queryKey: KEY,
    queryFn: listInbox,
    refetchInterval: (query) => (query.state.data?.some((i) => "notice" in i && i.notice === "loading") ? 1_000 : 3_000),
    refetchIntervalInBackground: false,
  });
}

export function useDismissInboxItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: dismissInboxItem,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
    },
  });
}

/**
 * FR-04.17/18 — answer a `lead_question` inbox item (PATCHes `poFeedback`).
 * One key per task: a form rebuilt while the answer is on its way (closed and
 * reopened, device turned) sees `sending` and cannot send it again. The draft is
 * dropped by the mutation itself, which still runs when the form is gone.
 */
export function useAnswerLeadQuestion(taskId: string) {
  const qc = useQueryClient();
  const mutationKey = ["lead-answer", taskId] as const;
  const sendingElsewhere = useIsMutating({ mutationKey }) > 0;
  const mutation = useMutation<ExternalTask, Error, { answerText: string; draftKey: string }>({
    mutationKey,
    mutationFn: ({ answerText }) => answerLeadQuestion(taskId, answerText),
    onSuccess: (_task, { draftKey }) => {
      dropDraft(qc, draftKey);
      // Awaited: Send stays off until the list no longer shows the question.
      return qc.invalidateQueries({ queryKey: KEY });
    },
  });
  return { ...mutation, sending: mutation.isPending || sendingElsewhere };
}
