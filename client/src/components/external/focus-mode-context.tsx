/*
 * FocusModeContext — bridges the "maximize terminal" toggle (A18, FR-01.62)
 * from the resizable shell (TaskDetailThreePane, which owns useThreePaneLayout)
 * to the maximize control rendered in the MIDDLE card's `.ft-head` (built up in
 * TaskDetailPage and passed to the shell as `center`, i.e. a shell descendant).
 *
 * Why a context and not a prop: the middle card's head must live under the SAME
 * Radix Tabs.Root as its body (the Transcript/Terminal tabs pin
 * getByRole("tab") for the whole terminal E2E corpus), so the card is composed
 * in the page. The shell provides this context around its children; the page's
 * center — rendered as a shell descendant — consumes it. No prop plumbing, no
 * lifted hook, and the shell's public contract is unchanged.
 *
 * The DEFAULT value is a safe no-op so the maximize button renders (and does
 * nothing) when the card is mounted OUTSIDE the shell — e.g. TaskDetailPage.test
 * mocks TaskDetailThreePane, so `center` renders without the provider.
 */

import { createContext, useContext } from "react";

/** On-demand Smart Viewer (tablet band only) — `available` is false everywhere
 *  else, so the toggle button simply does not render. */
export interface ViewerToggleApi {
  available: boolean;
  open: boolean;
  toggle: () => void;
  /** Open for good (the card may be drawn open for a chat step only). */
  keep?: () => void;
}

/** Desktop collapse of the right card (V8): `available` only on the 3-pane desktop. */
export interface SidebarToggleApi {
  available: boolean;
  collapsed: boolean;
  toggle: () => void;
  keep?: () => void;
}

export interface FocusModeApi {
  maximized: boolean;
  toggle: () => void;
  viewer: ViewerToggleApi;
  sidebar: SidebarToggleApi;
  /** Tablet without room for a file column: the files are a tab of the right card. */
  filesInRight: boolean;
}

const NOOP: FocusModeApi = {
  maximized: false,
  toggle: () => {},
  viewer: { available: false, open: false, toggle: () => {} },
  sidebar: { available: false, collapsed: false, toggle: () => {} },
  filesInRight: false,
};

export const FocusModeContext = createContext<FocusModeApi>(NOOP);

export function useFocusMode(): FocusModeApi {
  return useContext(FocusModeContext);
}
