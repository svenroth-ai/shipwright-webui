import { useId, useState, type ReactNode } from "react";
import { Info } from "lucide-react";

export function OrgSetupHelp({ topic, children }: { topic: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="contents">
      <button type="button" className="btn-outline btn-row-level h-11 w-11 shrink-0 rounded-full! px-0!"
        aria-label={`Help with ${topic}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <Info size={18} aria-hidden="true" />
      </button>
      <div id={id} hidden={!open} className="org-muted col-span-full text-sm">{children}</div>
    </div>
  );
}
