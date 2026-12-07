import { useSyncExternalStore } from "react";

import {
  readInputMode,
  readWidthClass,
  subscribeWidthClass,
  type InputMode,
  type WidthClass,
} from "../lib/widthClass";

export function useWidthClass(): WidthClass {
  return useSyncExternalStore(subscribeWidthClass, readWidthClass, () => "expanded" as const);
}

export function useInputMode(): InputMode {
  return useSyncExternalStore(subscribeWidthClass, readInputMode, () => "mouse" as const);
}
