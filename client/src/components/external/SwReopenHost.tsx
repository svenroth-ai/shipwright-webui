/*
 * SwReopenHost — the "New change" dialog of a project, opened by "Re-open" on a delivered Shipwright 2.0 change
 * (lib/swReopen). Mounted once in the shell; nothing runs until it is asked for.
 */
import { useEffect, useRef } from "react";

import { useProjectActions } from "../../hooks/useProjectActions";
import { closeSwReopen, useSwReopenRequest, type SwReopenRequest } from "../../lib/swReopen";
import { showNotice } from "../../lib/undoToast";
import { NewIssueModal } from "./NewIssueModal";

function ReopenDialog({ request }: { request: SwReopenRequest }) {
  const actions = useProjectActions(request.projectId);
  const found = actions.data?.actions.find((a) => a.id === "new-iterate") ?? null;
  // Once open, the dialog keeps its action: no refetch, failed or changed, closes it over typed text.
  const opened = useRef(found);
  if (found) opened.current = found;
  const action = opened.current;
  const missing = !action && (actions.data !== undefined || actions.isError);

  useEffect(() => {
    if (!missing) return;
    showNotice("The \"New change\" action of this project could not be loaded. Nothing was opened.");
    closeSwReopen();
  }, [missing]);

  if (!action) return null;
  return (
    <NewIssueModal
      open
      onOpenChange={(open) => !open && closeSwReopen()}
      action={action}
      projectActions={actions.data}
      initialProjectId={request.projectId}
      reopens={{ id: request.changeId, title: request.title }}
    />
  );
}

export function SwReopenHost() {
  const request = useSwReopenRequest();
  return request ? <ReopenDialog key={`${request.projectId}:${request.changeId}`} request={request} /> : null;
}
