import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { previewMessageHooks, type MessageTarget } from "../../lib/assistantWizardApi";
import { copyText } from "../../lib/clipboard";

export function MessagePickupHelp({ client }: { client: MessageTarget["client"] }) {
  const [copy, setCopy] = useState<"ready" | "done" | "failed">("ready");
  const preview = useMutation({ mutationFn: () => previewMessageHooks(client), retry: false, gcTime: 0 });
  const name = client === "codex" ? "Codex" : "Claude Code";
  const file = client === "codex" ? "~/.codex/hooks.json" : "~/.claude/settings.json";
  const snippet = preview.data ? JSON.stringify(preview.data.settings, null, 2) : "";
  return <details onToggle={(event) => {
    if (!event.currentTarget.open) { preview.reset(); setCopy("ready"); }
  }}>
    <summary className="cursor-pointer py-2 font-medium">Set up {name} once</summary>
    <div className="grid min-w-0 gap-3 [overflow-wrap:anywhere]">
      <p>Two small helpers called hooks let {name} pick up a note when you submit a prompt and report a receipt when it finishes.</p>
      <p>On the computer running Leadwright, open the WebUI at localhost. Preview the settings for this installation. Nothing is changed automatically.</p>
      {!snippet && <div className="org-actions">
        <button type="button" className="btn-outline btn-row-level" disabled={preview.isPending}
          onClick={() => preview.mutate()}>Preview settings</button>
      </div>}
      {preview.isError && <p role="alert">No preview available. Check that the WebUI is open locally and that Leadwright has been built and updated.</p>}
      {snippet && <>
        <p>Add both entries to <code>{file}</code> in your home folder, or the corresponding file in your custom profile. Keep your existing settings and avoid duplicate entries.</p>
        <details>
          <summary className="cursor-pointer py-2 font-medium">View settings</summary>
          <pre className="whitespace-pre-wrap break-all rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-xs">{snippet}</pre>
        </details>
        <div className="org-actions">
          <button type="button" className="btn-outline btn-row-level"
            onClick={() => void copyText(snippet).then(() => setCopy("done"), () => setCopy("failed"))}>Copy settings</button>
          {copy === "done" && <span role="status">Copied</span>}
          {copy === "failed" && <span role="alert">Open View settings and copy the text manually.</span>}
        </div>
        <p>Reopen the session in {name}. {client === "codex" ? "Use /hooks in the Codex CLI to review and trust both Leadwright entries." :
          "Use /hooks to check that both Leadwright entries are active."} Then enable pickup here for the selected session.</p>
      </>}
    </div>
  </details>;
}
