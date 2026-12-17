/*
 * TriageLegendButton — the "?" in the header that shows the severity key when it
 * does not fit on the pill line (FR-01.38).
 */
import * as Popover from "@radix-ui/react-popover";
import { CircleHelp } from "lucide-react";

import { SeverityLegend } from "./TriageSeverityNumber";
import { TOOLBAR_ICON_BUTTON } from "../common/toolbarStyles";

export function TriageLegendButton() {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" aria-label="Severity legend" data-testid="triage-legend-button" className={`${TOOLBAR_ICON_BUTTON} pointer-coarse:min-w-[44px]`}>
          <CircleHelp size={15} aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={8}
          aria-label="Severity legend"
          data-testid="triage-legend-popover"
          className="z-[70] rounded-[var(--radius-card)] border border-white/20 bg-[var(--triage-lane-solid)] px-4 py-3 text-white shadow-lg"
        >
          <p className="mb-2 mt-0 text-[12px] font-semibold uppercase tracking-[0.06em] text-white/70">Severity</p>
          <SeverityLegend stacked />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
