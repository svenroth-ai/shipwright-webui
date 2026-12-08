/*
 * EditorHost — keeps the markdown editor ABOVE every layout of a page.
 *
 * The viewer that offers "Edit" can disappear under an open editor (turning a
 * tablet swaps the layout, the viewer's pane stops being the one on screen).
 * An editor owned by that viewer would take the unsaved text with it, so a page
 * with changing layouts hosts it here. Without a host (Ship's Log, Triage) the
 * viewer opens its own, as before.
 */
import { createContext, lazy, Suspense, useContext, useMemo, useState, type ReactNode } from "react";

const MarkdownEditorModal = lazy(() =>
  import("./MarkdownEditorModal").then((m) => ({ default: m.MarkdownEditorModal })),
);

interface EditorHostValue {
  open: (projectId: string, path: string) => void;
  /** Bumped by every save, so each viewer fetches the file again. */
  savedTick: number;
}

const EditorHostContext = createContext<EditorHostValue | null>(null);

export const useEditorHost = () => useContext(EditorHostContext);

interface Props {
  /** The editor closes when this changes (another task on the same route). */
  scope?: string;
  children: ReactNode;
}

export function EditorHost({ scope, children }: Props) {
  const [file, setFile] = useState<{ projectId: string; path: string; scope?: string } | null>(null);
  const [savedTick, setSavedTick] = useState(0);
  if (file && file.scope !== scope) setFile(null);
  const value = useMemo<EditorHostValue>(
    () => ({ open: (projectId, path) => setFile({ projectId, path, scope }), savedTick }),
    [scope, savedTick],
  );
  return (
    <EditorHostContext.Provider value={value}>
      {children}
      {file && (
        <Suspense fallback={null}>
          <MarkdownEditorModal
            open
            onOpenChange={(open) => { if (!open) setFile(null); }}
            projectId={file.projectId}
            path={file.path}
            onSaved={() => setSavedTick((n) => n + 1)}
          />
        </Suspense>
      )}
    </EditorHostContext.Provider>
  );
}
