/*
 * Icon-only button that opens the NewIssueModal in `new-plain` mode —
 * a Claude session in the project's directory with no Shipwright skill.
 *
 * v0.4.0 — sits to the LEFT of `<CreateMenuSplitButton>` in the
 * TaskBoardPage header. The "+ New ▾" split-button still owns the three
 * skill modes (task / pipeline / iterate); Plain Claude is a sibling
 * affordance for users who just want a chat scoped to the project cwd.
 *
 * Behavior:
 *   - When `actionsList` contains an action with id "new-plain", the
 *     button is enabled and clicking calls `onSelect(plainAction)`.
 *   - When no such action is registered (custom .shipwright-webui/actions.json
 *     without it), the button hides itself rather than rendering a
 *     dead control.
 */

import { Terminal } from "lucide-react";

import { TOOLBAR_ICON_BUTTON } from "../common/toolbarStyles";
import type { ActionDefinition } from "../../lib/externalApi";

interface Props {
  actions: ActionDefinition[];
  onSelect: (action: ActionDefinition) => void;
  /** True while `useProjectActions` is loading. Matches CreateMenuSplitButton. */
  isLoading?: boolean;
}

export function PlainClaudeButton({ actions, onSelect, isLoading = false }: Props) {
  const plain = actions.find((a) => a.id === "new-plain");
  if (!plain) return null;

  return (
    <button
      type="button"
      onClick={() => onSelect(plain)}
      disabled={isLoading}
      data-testid="plain-claude-button"
      aria-label="Plain session — start a chat in this project's directory"
      className={TOOLBAR_ICON_BUTTON}
    >
      <Terminal size={16} strokeWidth={1.7} />
    </button>
  );
}
