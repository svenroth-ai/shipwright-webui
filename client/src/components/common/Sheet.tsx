/*
 * Sheet — the shell's overlay surface (FR-01.38), built on Radix Dialog so focus
 * trap, Escape, scroll lock, inert background and aria wiring stay Radix's.
 *
 * Compact width: a bottom sheet with two detents (half / full). Dragging the
 * grab handle or title down closes it (full steps to half first), up expands it.
 * The body scrolls on its own and never starts a drag.
 * `pinned` (forms): stays a bottom sheet however the device is turned, and no
 * drag moves or closes it.
 * Wider: a right-hand panel, or a popover anchored to `anchorRef`.
 */
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useCallback, useRef, useState, type ComponentProps, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from "react";

import { useWidthClass } from "../../hooks/useWidthClass";

export type Detent = "half" | "full";

export const DRAG_CLOSE_PX = 80;
export const DRAG_EXPAND_PX = 60;
/** A long swipe closes straight from full height. */
export const DRAG_DISMISS_PX = 220;

/** What a vertical drag of `dy` pixels (down = positive) does to a sheet. */
export function dragOutcome(dy: number, detent: Detent, opened: Detent = "half"): Detent | "close" {
  if (dy > DRAG_DISMISS_PX) return "close";
  // Step back to half only if the sheet started there; one swipe closes one that opened full.
  if (dy > DRAG_CLOSE_PX) return detent === "full" && opened === "half" ? "half" : "close";
  if (dy < -DRAG_EXPAND_PX) return "full";
  return detent;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  /** Keep the title for screen readers only. */
  hideTitle?: boolean;
  /** An optional status or other short element beside the visible title. */
  headerAccessory?: ReactNode;
  initialDetent?: Detent;
  /** Wider screens: anchor a popover here instead of the right-hand panel. */
  anchorRef?: RefObject<HTMLElement | null>;
  /** A bottom sheet at any width (a wide screen in the phone layout). */
  bottom?: boolean;
  testId?: string;
  contentClassName?: string;
  /** Id of an element read out with the title. */
  describedBy?: string;
  pinned?: boolean;
  /** As high as its content, never switched to a detent (a short form). */
  fit?: boolean;
  onOpenAutoFocus?: (e: Event) => void;
  onInteractOutside?: ComponentProps<typeof Dialog.Content>["onInteractOutside"];
  /** Called as the closed sheet hands the focus back (useDialogHandoff). */
  onCloseAutoFocus?: (event: Event) => void;
}

/** Assumed until the popover's own height is measured. */
const POPOVER_GUESS_PX = 240;

function popoverStyle(anchor: HTMLElement, height: number): CSSProperties {
  const r = anchor.getBoundingClientRect();
  const right = Math.max(8, window.innerWidth - r.right);
  const below = window.innerHeight - r.bottom - 12;
  const above = r.top - 12;
  // Too tall for the room below the button (a row near the bottom of a list):
  // open upwards if there is more room there, and never past the screen edge.
  const up = (height || POPOVER_GUESS_PX) > below && above > below;
  const maxHeight = `min(70dvh, ${Math.max(up ? above : below, 0)}px)`;
  return up ? { top: "auto", bottom: window.innerHeight - r.top + 4, right, maxHeight } : { top: r.bottom + 4, right, maxHeight };
}

export function Sheet({
  open,
  onOpenChange,
  title,
  children,
  hideTitle = false,
  headerAccessory,
  initialDetent = "half",
  anchorRef,
  bottom = false,
  testId,
  contentClassName,
  describedBy,
  pinned = false,
  fit = false,
  onOpenAutoFocus,
  onInteractOutside,
  onCloseAutoFocus,
}: Props) {
  const narrow = useWidthClass() === "compact";
  const compact = pinned || bottom || narrow;
  const [detent, setDetent] = useState<Detent>(initialDetent);
  const [drag, setDrag] = useState<{ from: number; dy: number } | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [natural, setNatural] = useState(0);
  // The content's full height, whatever cap it has at the moment.
  const measure = useCallback((el: HTMLDivElement | null) => {
    const inner = el?.querySelector<HTMLElement>(".sw-sheet-body");
    if (el && inner) setNatural(el.offsetHeight - inner.clientHeight + inner.scrollHeight);
  }, []);

  // Reset during render, so a reopened sheet never paints its previous height.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDetent(initialDetent);
      setDrag(null);
    }
  }

  const variant = compact ? "bottom" : anchorRef ? "popover" : "panel";

  const draggable = compact && !pinned;
  const dragHandlers = draggable
    ? {
        onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
          if ((e.target as HTMLElement).closest("button")) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          setDrag({ from: e.clientY, dy: 0 });
        },
        onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
          const y = e.clientY;
          setDrag((d) => (d ? { from: d.from, dy: y - d.from } : d));
        },
        onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
          if (!drag) return;
          const next = dragOutcome(e.clientY - drag.from, detent, initialDetent);
          setDrag(null);
          if (next === "close") onOpenChange(false);
          else setDetent(next);
        },
        onPointerCancel: () => setDrag(null),
      }
    : {};

  const style: CSSProperties | undefined =
    variant === "popover" && anchorRef?.current
      ? popoverStyle(anchorRef.current, natural)
      : drag && variant === "bottom"
        ? { transform: `translateY(${Math.max(drag.dy, -24)}px)` }
        : undefined;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={`sw-sheet-scrim${variant === "popover" ? " sw-sheet-scrim--clear" : ""}`} />
        <Dialog.Content
          ref={measure}
          className={`sw-sheet sw-sheet--${variant}${contentClassName ? ` ${contentClassName}` : ""}`}
          data-detent={compact ? (fit ? "fit" : detent) : undefined}
          data-testid={testId}
          aria-describedby={describedBy}
          style={style}
          onOpenAutoFocus={(e) => {
            returnFocus.current = document.activeElement as HTMLElement | null;
            onOpenAutoFocus?.(e);
          }}
          onInteractOutside={onInteractOutside}
          onCloseAutoFocus={(e) => {
            onCloseAutoFocus?.(e);
            if (e.defaultPrevented || !returnFocus.current?.isConnected) return;
            e.preventDefault();
            returnFocus.current.focus();
          }}
          // A detent change follows a typed field: give it the full height.
          onFocus={(e) => {
            if (compact && /^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) setDetent("full");
          }}
        >
          <div className="sw-sheet-head" data-testid="sheet-drag-handle" {...dragHandlers}>
            {/* On a pinned sheet the handle is decoration only: it has no drag. */}
            {compact && <div className="sw-sheet-grab" aria-hidden="true" />}
            <div className={hideTitle ? "sr-only" : "sw-sheet-bar"}>
              <Dialog.Title className="sw-sheet-title">{title}</Dialog.Title>
              {headerAccessory}
              {!hideTitle && (
                <Dialog.Close className="sw-sheet-close" aria-label="Close">
                  <X size={18} aria-hidden="true" />
                </Dialog.Close>
              )}
            </div>
          </div>
          <div className="sw-sheet-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
