import { useId, type ComponentPropsWithoutRef } from "react";

/** Keep the visible group name inside the fieldset's reading surface. */
export function AssistantFormGroup({ title, className, children, ...props }: ComponentPropsWithoutRef<"fieldset"> & {
  title: string;
  className: string;
}) {
  const labelId = useId();
  return (
    <fieldset {...props} className={className} aria-labelledby={labelId}>
      <div id={labelId} className="aw-group-title">{title}</div>
      {children}
    </fieldset>
  );
}
