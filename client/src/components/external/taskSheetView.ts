/* Which page the phone's card action sheet shows: its menu or one sub-menu. */
import { createContext } from "react";

export type TaskSheetView = "root" | "move" | "state";

export const TaskSheetViewContext = createContext<{ view: TaskSheetView; setView: (v: TaskSheetView) => void }>({
  view: "root",
  setView: () => {},
});
