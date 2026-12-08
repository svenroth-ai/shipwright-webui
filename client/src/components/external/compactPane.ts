/* The panes of Task Detail, shared by the page and the column shell. */
export type PaneId = "left" | "center" | "right";

/** What the right card shows; "files" only when a tablet has no file column. */
export type RightSegment = "files" | "info" | "viewer";

/** Phone: only the pane on screen is reachable; the others stay mounted. */
export function compactPaneA11y(compact: boolean, active: PaneId, pane: PaneId) {
  const id = `task-pane-${pane}`;
  if (!compact) return { id };
  const inactive = active !== pane;
  return { id, "aria-hidden": inactive || undefined, inert: inactive || undefined } as const;
}
