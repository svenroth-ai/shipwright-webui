/*
 * The Triage page's one action form (FR-01.38): rows and the details ask for a
 * form, the page shows it (TriageActionDialogs). Held by the page, so a row that
 * leaves or is rebuilt never takes an open form (and its typed text) with it.
 */
import { createContext, useContext } from "react";

import type { TriageItem } from "../../lib/triageApi";

export type TriageActionKind = "dismiss" | "resolve" | "snooze" | "promote" | "edit";

export interface TriageActionRequest {
  kind: TriageActionKind;
  projectId: string;
  item: TriageItem;
  /** Prefilled reason (Resolve names its task; the details pass their field). */
  reason?: string;
  /** Where a menu opens from on a tablet. */
  anchor?: HTMLElement | null;
  /** Called after the write succeeded. */
  onDone?: () => void;
}

export const TriageActionContext = createContext<(request: TriageActionRequest) => void>(() => undefined);

export const useTriageAction = () => useContext(TriageActionContext);
