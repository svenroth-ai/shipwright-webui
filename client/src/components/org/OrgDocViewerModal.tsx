/*
 * OrgDocViewerModal — read-only viewer for a GET-only org document (the
 * shared-documents block's four tiles, and a lead's `learnings.md`). Design
 * Notes, "Docs block — view-only contract": markdown renders through the
 * existing `DocumentMarkdown` pipeline (no edit affordance, no save path);
 * the `leadwright.json` assistants view isn't markdown, so it renders pretty-printed instead. A
 * missing file shows a visible "not found" state, never a blank/broken pane.
 */

import { useQuery } from "@tanstack/react-query";
import { AlertCircle, FileQuestion, FileText, Loader2 } from "lucide-react";

import { DocumentMarkdown } from "../external/SmartViewer/DocumentMarkdown";
import { ApiError } from "../../lib/externalApi";
import { DecisionLogDisplay } from "./DecisionLogDisplay";
import { OrgViewerDialog } from "./OrgViewerDialog";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  queryKey: readonly unknown[];
  fetcher: () => Promise<string>;
  renderAs?: "markdown" | "json" | "decisions";
}

export function OrgDocViewerModal({ open, onOpenChange, title, queryKey, fetcher, renderAs = "markdown" }: Props) {
  const { data, isLoading, error } = useQuery({
    queryKey,
    queryFn: fetcher,
    enabled: open,
    retry: false,
  });

  const notFound = error instanceof ApiError && error.status === 404;

  return (
    <OrgViewerDialog
      open={open}
      onOpenChange={onOpenChange}
      testId="org-doc-viewer-modal"
      closeTestId="org-doc-viewer-close"
      title={title}
      subtitle="Read only."
      mono
      icon={<FileText size={14} className="shrink-0 text-[var(--color-accent,#857568)]" aria-hidden="true" />}
    >
          <div className="min-h-0 flex-1 overflow-auto p-4">
            {isLoading && (
              <div className="flex h-full items-center justify-center text-[12px]" style={{ color: "var(--color-muted, #6b7280)" }} data-testid="org-doc-viewer-loading">
                <Loader2 size={16} className="mr-2 animate-spin" /> Loading…
              </div>
            )}
            {!isLoading && notFound && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-[12px]" style={{ color: "var(--color-muted, #6b7280)" }} data-testid="org-doc-viewer-not-found">
                <FileQuestion size={20} aria-hidden="true" />
                <span>{title} doesn't exist yet.</span>
              </div>
            )}
            {!isLoading && error && !notFound && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-[12px]" style={{ color: "var(--color-error, #DC2626)" }} data-testid="org-doc-viewer-error">
                <AlertCircle size={20} aria-hidden="true" />
                <span>Couldn't load {title}: {error instanceof Error ? error.message : "unknown error"}</span>
              </div>
            )}
            {!isLoading && !error && data !== undefined && renderAs === "markdown" && (
              <DocumentMarkdown text={data} />
            )}
            {!isLoading && !error && data !== undefined && renderAs === "decisions" && <DecisionLogDisplay text={data} />}
            {!isLoading && !error && data !== undefined && renderAs === "json" && (
              <pre className="markdown-body text-xs leading-relaxed" data-testid="org-doc-viewer-json">
                {(() => {
                  try {
                    return JSON.stringify(JSON.parse(data), null, 2);
                  } catch {
                    return data;
                  }
                })()}
              </pre>
            )}
          </div>
    </OrgViewerDialog>
  );
}
