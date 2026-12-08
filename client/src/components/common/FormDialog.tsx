/*
 * FormDialog — a form dialog that is a full-height bottom sheet on a phone
 * (FR-01.38), and also on a tablet held upright with `sheetOnTouch`; else the
 * centred dialog. `fit` makes the sheet as high as a short form needs.
 *
 * `children` is the same form in both: its first child is the scrolling field
 * list, its last child the button bar. `header` is the desktop dialog's header
 * (with its own Dialog.Title); the sheet brings its title and close button.
 * The form is chosen when the dialog opens: turning the phone while typing must
 * not rebuild the form under the person's fingers. The sheet is pinned: it does
 * not become a side panel, and a drag on its head does not throw the input away.
 * Styles: styles/board.css `.form-sheet`.
 */
import * as Dialog from "@radix-ui/react-dialog";
import { useState, type ReactNode } from "react";

import { useDetailPanel } from "../../hooks/useDetailPanel";
import { useInputMode, useWidthClass } from "../../hooks/useWidthClass";
import { Sheet } from "./Sheet";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  testId: string;
  title: string;
  subtitle: string;
  /** Desktop dialog box. */
  className: string;
  header: ReactNode;
  /** "form" = the grey-beige form ground, "plain" = white. */
  ground?: "form" | "plain";
  /** Also use the sheet on a touch tablet held upright. */
  sheetOnTouch?: boolean;
  /** The sheet is as high as its content, not the full screen. */
  fit?: boolean;
  children: ReactNode;
}

export function FormDialog({
  open,
  onOpenChange,
  testId,
  title,
  subtitle,
  className,
  header,
  ground = "form",
  sheetOnTouch = false,
  fit = false,
  children,
}: Props) {
  const narrow = useWidthClass() === "compact";
  const touch = useInputMode() === "touch";
  const sideways = useDetailPanel();
  const compactNow = narrow || (sheetOnTouch && touch && !sideways);
  const [atOpen, setAtOpen] = useState({ open, compact: compactNow });
  if (atOpen.open !== open) setAtOpen({ open, compact: compactNow });
  if (open ? atOpen.compact : compactNow) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange} title={title} initialDetent="full" fit={fit} pinned testId={testId}>
        <div className={`form-sheet form-sheet--${ground}`}>
          <p className="form-sheet-subtitle">{subtitle}</p>
          {children}
        </div>
      </Sheet>
    );
  }
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content className={className} data-testid={testId}>
          {header}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
