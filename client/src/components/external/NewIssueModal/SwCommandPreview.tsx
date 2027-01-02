/* The command "New change" runs for a 2.0 project; the server builds it from the arguments it runs. */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { previewSwStart } from "../../../lib/swStart";
import { CommandPreviewPanel } from "../CommandPreviewPanel";
import { FieldLabel } from "./FieldLabel";
import type { UseNewIssueFormReturn } from "./useNewIssueForm";

export function SwCommandPreview({ form }: { form: UseNewIssueFormReturn }) {
  const projectId = form.selectedProject?.id ?? "";
  const inputs = JSON.stringify({ title: form.title, description: form.description, client: form.runtime, mode: form.autonomy, ...(form.swFix ? { fix: true } : {}), ...(form.reopens ? { reopens: form.reopens.id } : {}) });
  const [debounced, setDebounced] = useState(inputs);
  useEffect(() => {
    const handle = setTimeout(() => setDebounced(inputs), 250);
    return () => clearTimeout(handle);
  }, [inputs]);
  const { data } = useQuery({
    queryKey: ["sw-start-preview", projectId, debounced],
    queryFn: () => previewSwStart(projectId, JSON.parse(debounced)),
    enabled: form.moreOptionsOpen && projectId !== "",
    placeholderData: (previous) => previous,
  });
  return (
    <FieldLabel label="Command preview" hint="the command Shipwright 2.0 runs · auto-updates">
      <CommandPreviewPanel
        mode="new-iterate"
        command={data ?? ""}
        title={form.title}
        description={form.description}
        projectPath={form.selectedProject?.path ?? ""}
        sessionUuid=""
      />
    </FieldLabel>
  );
}
