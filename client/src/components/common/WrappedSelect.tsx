import type { ComponentPropsWithoutRef } from "react";

interface Props extends ComponentPropsWithoutRef<"select"> {
  /** The selected option's exact text, when its length is not fixed by the app. */
  selectedLabel?: string;
  wrap?: boolean;
  fill?: boolean;
}

/** Keep the native picker and its accessible value; wrap only the visible copy. */
export function WrappedSelect({ selectedLabel, wrap = true, fill = false, ...props }: Props) {
  const select = <select {...props} />;
  if (!wrap) return select;
  return (
    <span className="sw-select-wrap" data-full-width={fill || undefined}>
      {select}
      {selectedLabel && <span className="sw-select-value" aria-hidden="true">{selectedLabel}</span>}
    </span>
  );
}
