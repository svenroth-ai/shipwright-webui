/*
 * HeaderMenuItems — the dropdown form of the task header menu (Campaign C / C6).
 * Purely presentational: the entries come from headerMenuModel, every action is
 * a callback owned by HeaderMenu.
 */
import { Fragment } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";

import { headerSheetEntries, type HeaderMenuEntry, type HeaderMenuItemsProps } from "./headerMenuModel";
import { menuLayer } from "../../../lib/menuLayer";

const ITEM =
  "flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] outline-none transition " +
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)] ";

function itemClass(entry: HeaderMenuEntry): string {
  if (entry.danger) return `${ITEM}text-[var(--color-error,#DC2626)] hover:bg-[var(--color-error,#DC2626)]/10`;
  const tone = entry.muted ? "text-[var(--color-muted,#6b7280)]" : "text-[var(--color-text,#1a1a1a)]";
  return `${ITEM}${tone} hover:bg-[var(--color-muted-bg,#ede8e1)] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60`;
}

function select(entry: HeaderMenuEntry, event: Event) {
  if (entry.keepOpen) {
    event.preventDefault();
    entry.run();
    return;
  }
  // "frame": let Radix close the menu so its focus scope releases (copy fallback,
  // and the confirm-dialog focus-trap race, v0.8.2 AC-1). "delayed": 80 ms covers
  // Radix cleanup + a fresh tick to focus the new portal.
  if (entry.when === "frame") requestAnimationFrame(() => entry.run());
  else if (entry.when === "delayed") window.setTimeout(entry.run, 80);
  else entry.run();
}

export function HeaderMenuItems(props: HeaderMenuItemsProps) {
  return (
    <DropdownMenu.Portal container={menuLayer()}>
      <DropdownMenu.Content
        align="end"
        sideOffset={6}
        className="z-50 min-w-[200px] rounded-lg border border-[var(--color-border,#e0dbd4)] bg-[var(--color-surface,#ffffff)] p-1 shadow-[var(--shadow-card,0_6px_30px_rgba(0,0,0,0.10))]"
        data-testid="task-detail-menu"
      >
        {headerSheetEntries(props).map((entry) => (
          <Fragment key={entry.id}>
            {entry.separatorBefore && <DropdownMenu.Separator className="my-1 h-px bg-[var(--color-border,#e0dbd4)]" />}
            <DropdownMenu.Item
              disabled={entry.disabled}
              onSelect={(e) => select(entry, e)}
              className={itemClass(entry)}
              data-testid={`task-detail-menu-${entry.id}`}
            >
              <entry.icon
                size={16}
                aria-hidden="true"
                className={entry.danger ? "shrink-0 text-[var(--color-error,#DC2626)]" : "shrink-0 text-[var(--color-muted,#6b7280)]"}
              />
              {entry.label}
            </DropdownMenu.Item>
          </Fragment>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}
