import { LayoutGrid, List } from "lucide-react";

import { SegmentedControl } from "../common/SegmentedControl";

export type TaskBoardView = "board" | "list";

interface Props {
  value: TaskBoardView;
  onChange: (next: TaskBoardView) => void;
}

const options = [
  { value: "board", accessibleName: "Board", testId: "view-toggle-board", label: <><LayoutGrid size={13} aria-hidden /><span className="view-toggle-label">Board</span></> },
  { value: "list", accessibleName: "List", testId: "view-toggle-list", label: <><List size={13} aria-hidden /><span className="view-toggle-label">List</span></> },
] as const;

export function ViewToggle({ value, onChange }: Props) {
  return <SegmentedControl<TaskBoardView> options={options} value={value} onChange={onChange} label="Task view" testId="view-toggle-root" tone="dark" className="board-view-switch" />;
}
