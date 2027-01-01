import { Children, Fragment, isValidElement, type ReactNode, type ComponentPropsWithoutRef } from "react";
import { MenuField, type Choice, type MenuChoice } from "./MenuField";

function text(children: ReactNode): string {
  return Children.toArray(children).map(child =>
    typeof child === "string" || typeof child === "number" ? String(child)
      : isValidElement<{ children?: ReactNode }>(child) ? text(child.props.children) : ""
  ).join("");
}

function choices(children: ReactNode): MenuChoice[] {
  return Children.toArray(children).flatMap<MenuChoice>(child => {
    if (!isValidElement<{value?: string | number; label?: string; disabled?: boolean; children?: ReactNode}>(child)) return [];
    if (child.type === Fragment) return choices(child.props.children);
    if (child.type === "optgroup") {
      return [{ label: child.props.label ?? "", choices: choices(child.props.children).filter((option): option is Choice => "value" in option)
        .map(option => child.props.disabled ? { ...option, disabled: true } : option) }];
    }
    if (child.type !== "option") return [];
    const label = text(child.props.children);
    return [{value: String(child.props.value ?? label), label, disabled: child.props.disabled}];
  });
}

type Props = Omit<ComponentPropsWithoutRef<"button">, "value" | "onChange" | "type"> & {
  value?: string;
  children: ReactNode;
  onChange: (value: string) => void;
};

/** Render conventional option lists through the shared Board menu, including groups. */
export function MenuSelect({value = "", children, onChange, disabled = false, className = "org-control", ...triggerProps}: Props) {
  return <MenuField value={value} options={choices(children)} onChange={onChange}
    disabled={disabled} className={className.replace(/\bsw-select\b/g, "")} triggerProps={triggerProps} />;
}
