import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown } from "lucide-react";
import { useId, useRef, useState, type ComponentPropsWithoutRef } from "react";
import { menuIsOpen, menuLayer } from "../../lib/menuLayer";

export type Choice = { value: string; label: string; disabled?: boolean };
export type ChoiceGroup = { label: string; choices: Choice[] };
export type MenuChoice = Choice | ChoiceGroup;

/** A single-choice form field using the board's menu and shared portal, also inside dialogs. */
export function MenuField({
  label, value, options, onChange, disabled, className, triggerProps,
}: {
  label?: string;
  value: string;
  options: MenuChoice[];
  onChange: (value: string) => void;
  disabled: boolean;
  className: string;
  triggerProps?: Pick<ComponentPropsWithoutRef<"button">, "id" | "aria-label" | "aria-labelledby" | "aria-disabled" | "autoFocus">;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const flat = options.flatMap(option => "choices" in option ? option.choices : [option]);
  const selected = flat.find(option => option.value === value);
  const item = (option: Choice) => (
    <DropdownMenu.RadioItem
      key={option.value}
      value={option.value}
      data-value={option.value}
      disabled={option.disabled}
      className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[var(--color-text)] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)] data-[highlighted]:bg-[var(--color-muted-bg)] data-[disabled]:cursor-default data-[disabled]:text-[var(--color-muted)] pointer-coarse:text-base"
    >
      <span className="w-4 shrink-0"><DropdownMenu.ItemIndicator><Check size={16} aria-hidden /></DropdownMenu.ItemIndicator></span>
      <span className="wrap-anywhere">{option.label}</span>
    </DropdownMenu.RadioItem>
  );
  return (
    <span className="grid min-w-0 max-w-full gap-1">
      {label && <span id={id}>{label}</span>}
      <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
        <DropdownMenu.Trigger
          {...triggerProps}
          ref={trigger}
          type="button"
          // Opening on touch-down lets the same tap dismiss the menu on WebKit.
          // Use the completed click for both pointers. Radix handles keyboard activation.
          onPointerDown={event => event.preventDefault()}
          onKeyDown={event => {
            // A rapid follow-up key can arrive while focus is still returning
            // from the trigger to Radix's newly mounted menu.
            if (!open || !["Home", "End", "Enter", " "].includes(event.key)) return;
            event.preventDefault();
            if (event.key === "Home" || event.key === "End") {
              const items = content.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]:not([aria-disabled="true"])');
              const item = event.key === "End" ? items?.[items.length - 1] : items?.[0];
              item?.focus();
            }
          }}
          onClick={() => setOpen(!open)}
          className={"sw-menu-field-trigger " + className}
          aria-labelledby={label ? id : triggerProps?.["aria-labelledby"]}
          value={value}
          data-value={value}
          aria-describedby={id + "-value"}
          disabled={disabled}
        >
          <span className="flex items-center justify-between gap-2 text-left">
            <span id={id + "-value"} className="wrap-anywhere">{selected?.label ?? "Selection unavailable"}</span>
            <ChevronDown size={16} className="shrink-0" aria-hidden />
          </span>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal container={menuLayer()}>
          <DropdownMenu.Content
            ref={content}
            align="start"
            sideOffset={4}
            collisionPadding={8}
            onFocusOutside={event => {
              if (trigger.current?.contains(event.target as Node)) event.preventDefault();
            }}
            onPointerDownOutside={event => {
              if (trigger.current?.contains(event.target as Node)) event.preventDefault();
            }}
            // Radix restores focus asynchronously. A newly opened menu owns it now.
            onCloseAutoFocus={event => { if (menuIsOpen()) event.preventDefault(); }}
            aria-label={label}
            className="z-[80] w-[var(--radix-dropdown-menu-trigger-width,min(20rem,90vw))] max-h-[min(60dvh,var(--radix-dropdown-menu-content-available-height,60dvh))] overflow-y-auto overscroll-contain rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] p-1 text-sm shadow-[var(--shadow-card)] motion-safe:animate-[motion-fade-up_var(--motion-fast)_var(--ease-entrance)]"
          >
            <DropdownMenu.RadioGroup value={value} onValueChange={next => { if (next !== value) onChange(next); }}>
              {options.map(option => "choices" in option ? (
                <DropdownMenu.Group key={option.label} aria-label={option.label}>
                  <DropdownMenu.Label className="px-2 py-1 text-xs font-semibold text-[var(--color-muted)]">{option.label}</DropdownMenu.Label>
                  {option.choices.map(item)}
                </DropdownMenu.Group>
              ) : item(option))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </span>
  );
}
