/*
 * MarkdownRenderer — SmartViewer's .md / .markdown pane. Renders project
 * files through <DocumentMarkdown> (controlled-HTML + frontmatter + anchor
 * nav — distinct from the transcript's XSS-locked <MarkdownText>) and adds a
 * pop-out button + an Edit button + a single page-level horizontal scrollbar.
 *
 * The pop-out button delegates to an `onPopOut` callback — the parent opens
 * the centered in-app <SmartViewerModal>, NOT a new browser tab. When
 * `onPopOut` is omitted (the modal-nested instance), the button is suppressed.
 *
 * The Edit button (FR-01.34) opens the lazily-loaded <MarkdownEditorModal>
 * (TipTap rich editor → markdown save). It is shown whenever `projectId` +
 * `path` + `onSaved` are all provided. `onSaved` used to be wired only by
 * the primary inline pane (suppressing Edit inside a modal-nested instance,
 * "no modal-in-modal") — decoupled in iterate-2026-08-31-shipslog-documents-
 * panel: SmartViewer.tsx now always wires `onSaved` regardless of `popOut`,
 * so a modal-nested viewer (SmartViewerModal, TriageFilePanel) can edit too.
 * Nesting MarkdownEditorModal inside another Dialog (SmartViewerModal /
 * TriageDetailModal) is intentional — Radix dialogs portal to <body> and
 * stack correctly; only the pop-out AFFORDANCE itself stays non-recursive
 * (`onPopOut` is still omitted for the nested instance, so it renders no
 * further "Pop out" button). The modal is `React.lazy`-loaded so
 * TipTap/ProseMirror stays out of the initial bundle.
 */

import { lazy, Suspense, useMemo, useState } from "react";
import { ExternalLink, Pencil } from "lucide-react";

import { fileUrl } from "../../../lib/externalApi";
import { sessionFileUrl } from "../../../lib/sessionFileApi";
import { DocumentMarkdown } from "./DocumentMarkdown";
import { resolveDocPath } from "./useDocNavigation";
import { useEditorHost } from "./EditorHost";

const MarkdownEditorModal = lazy(() =>
  import("./MarkdownEditorModal").then((m) => ({ default: m.MarkdownEditorModal })),
);

interface Props {
  text: string;
  /** Open the file in the centered in-app pop-out modal. Omitted inside the
   *  modal itself so the nested viewer renders no further pop-out button. */
  onPopOut?: () => void;
  /** Follow a relative `*.md(#frag)` cross-file link in-pane (AC8). */
  onDocLinkClick?: (href: string) => void;
  /** Scroll to this fragment once, after a cross-file navigation lands. */
  scrollToFragment?: string | null;
  /** Project id — required (with `path` + `onSaved`) to show the Edit button. */
  projectId?: string;
  /** Current file path (project-root-relative POSIX). */
  path?: string;
  /** Outside-project file: relative images are served by the task-scoped session-file route. */
  sessionTaskId?: string;
  /** Re-fetch callback fired after a successful in-app edit. Its presence
   *  (now wired by every caller — see module doc) gates the Edit button. */
  onSaved?: () => void;
}

const TOOLBAR_BTN =
  "inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] font-medium";

export function MarkdownRenderer({
  text,
  onPopOut,
  onDocLinkClick,
  scrollToFragment,
  projectId,
  path,
  sessionTaskId,
  onSaved,
}: Props) {
  const [editorOpen, setEditorOpen] = useState(false);
  const editorHost = useEditorHost();
  // Relative images resolve against THIS file's folder and load through the same file route as the
  // document itself — the browser would otherwise resolve them against the app URL (broken image).
  const resolveImageSrc = useMemo(() => {
    if (!path || !(projectId || sessionTaskId)) return undefined;
    return (src: string): string => {
      const target = resolveDocPath(path, src).path;
      return sessionTaskId ? sessionFileUrl(sessionTaskId, target) : fileUrl(projectId!, target);
    };
  }, [projectId, sessionTaskId, path]);
  const canEdit = Boolean(projectId && path && onSaved);

  // Sven feedback (2026-07-17): the Edit / Pop out controls were muted-grey on a
  // near-invisible light border. Black text + black border makes them legible on
  // the white reading surface. Tokens keep the no-hardcoded-colors guard green.
  const btnStyle = {
    background: "var(--color-surface, #ffffff)",
    border: "1px solid var(--color-text, #1a1a1a)",
    color: "var(--color-text, #1a1a1a)",
  };

  return (
    <div className="relative flex h-full flex-col" data-testid="smart-viewer-markdown-wrap">
      {(canEdit || onPopOut) && (
        <div className="sv-actions absolute right-3 top-2 z-10 flex shrink-0 items-center gap-1.5 max-[599px]:static max-[599px]:justify-end max-[599px]:px-3 max-[599px]:py-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => (editorHost ? editorHost.open(projectId!, path!) : setEditorOpen(true))}
              className={TOOLBAR_BTN + " max-[599px]:min-h-11 max-[599px]:min-w-11"}
              style={btnStyle}
              data-testid="smart-viewer-edit"
              title="Edit this file in a rich-text editor"
            >
              <Pencil size={12} aria-hidden="true" />
              Edit
            </button>
          )}
          {onPopOut && (
            <button
              type="button"
              onClick={onPopOut}
              className={TOOLBAR_BTN + " max-[599px]:min-h-11 max-[599px]:min-w-11"}
              style={btnStyle}
              data-testid="smart-viewer-popout"
              title="Expand to a larger view"
            >
              <ExternalLink size={12} aria-hidden="true" />
              Pop out
            </button>
          )}
        </div>
      )}
      <div
        className="smart-viewer-markdown min-h-0 flex-1 overflow-auto p-5"
        style={{ background: "var(--color-surface, #ffffff)" }}
        data-testid="smart-viewer-markdown"
        role="region"
        aria-label="File preview"
        tabIndex={0}
      >
        <DocumentMarkdown
          text={text}
          onDocLinkClick={onDocLinkClick}
          scrollToFragment={scrollToFragment}
          resolveImageSrc={resolveImageSrc}
        />
      </div>
      {canEdit && editorOpen && (
        <Suspense fallback={null}>
          <MarkdownEditorModal
            open
            onOpenChange={setEditorOpen}
            projectId={projectId!}
            path={path!}
            onSaved={() => onSaved!()}
          />
        </Suspense>
      )}
    </div>
  );
}
