/*
 * Is the editor laid out as the phone's full-screen sheet? The SAME condition as
 * the media query in styles/md-editor-touch.css (a test holds them together):
 * a touch device that is narrow, or a phone held sideways.
 */
import { useSyncExternalStore } from "react";

import { MEDIUM_MIN_PX } from "../../../lib/widthClass";

export const PHONE_EDITOR_QUERY = `(pointer: coarse) and (max-width: ${MEDIUM_MIN_PX - 1}px), (pointer: coarse) and (max-height: 500px)`;

const list = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(PHONE_EDITOR_QUERY) : null;

function subscribe(onChange: () => void): () => void {
  const mql = list();
  mql?.addEventListener?.("change", onChange);
  return () => mql?.removeEventListener?.("change", onChange);
}

export function usePhoneEditorLayout(): boolean {
  return useSyncExternalStore(subscribe, () => list()?.matches === true, () => false);
}
