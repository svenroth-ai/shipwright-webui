import { useId, type ComponentPropsWithoutRef } from "react";

/** Keep the visible group name inside the fieldset's reading surface. */
export function AssistantFormGroup({ title, className = "aw-fs", children, ...props }: ComponentPropsWithoutRef<"fieldset"> & {
  title: string;
}) {
  const labelId = useId();
  return (
    <fieldset {...props} className={className} aria-labelledby={labelId}>
      <div id={labelId} className="aw-group-title">{title}</div>
      {children}
    </fieldset>
  );
}
