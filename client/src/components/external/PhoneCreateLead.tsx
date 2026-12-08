/*
 * PhoneCreateLead — the top entries of the phone's single "+" menu for one
 * project (FR-01.38): plain Claude and, where the project offers it, the dev
 * server preview. Wider screens keep their own buttons in the board header.
 */
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Loader2, Play, Terminal } from "lucide-react";

import type { ActionDefinition } from "../../lib/externalApi";
import { CreateMenuSeparator } from "./CreateMenuIntentItems";
import { runPreview, usePreviewStarting } from "./PreviewButton";

export const PHONE_ENTRY_CLS =
  "flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[16px] font-medium " +
  "text-[var(--color-text)] outline-none focus:bg-[var(--color-muted-bg)] hover:bg-[var(--color-muted-bg)]";

interface Props {
  plain: ActionDefinition | undefined;
  onSelect: (action: ActionDefinition) => void;
  /** Set only for a genuinely selected project with preview enabled. */
  preview: { projectId: string; readyTimeoutSeconds: number | null } | null;
}

export function PhoneCreateLead({ plain, onSelect, preview }: Props) {
  const starting = usePreviewStarting(preview?.projectId ?? "");
  return (
    <>
      {plain && (
        <DropdownMenu.Item data-testid="plain-claude-button" onSelect={() => onSelect(plain)} className={PHONE_ENTRY_CLS}>
          <Terminal size={20} aria-hidden="true" />
          Plain Claude
        </DropdownMenu.Item>
      )}
      {preview && (
        <DropdownMenu.Item
          data-testid="preview-button"
          disabled={starting}
          onSelect={() => void runPreview(preview.projectId, preview.readyTimeoutSeconds)}
          className={PHONE_ENTRY_CLS}
        >
          {starting ? <Loader2 size={20} className="animate-spin" aria-hidden="true" /> : <Play size={20} aria-hidden="true" />}
          {starting ? "Starting preview…" : "Preview"}
        </DropdownMenu.Item>
      )}
      <CreateMenuSeparator />
    </>
  );
}
