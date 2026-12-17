/*
 * DensityToggle — the per-surface header control for comfortable ⇄ compact
 * density (A21, FR-01.65, AC5). Reads the ONE shared density cell (useDensity)
 * so it stays in sync with the palette command and every other surface. The
 * clickable equivalent of the palette's density command (AC7).
 */

import { Rows2, Rows3 } from "lucide-react";
import { TOOLBAR_ICON_BUTTON } from "../common/toolbarStyles";
import { useDensity } from "../../hooks/useDensity";

interface Props {
  className?: string;
}

export function DensityToggle({ className }: Props) {
  const { density, toggleDensity } = useDensity();
  const compact = density === "compact";
  const label = compact ? "Comfortable rows" : "Compact rows";
  return (
    <button
      type="button"
      onClick={toggleDensity}
      className={TOOLBAR_ICON_BUTTON + (className ? " " + className : "")}
      aria-pressed={compact}
      aria-label={label}
      data-testid="density-toggle"
    >
      {compact ? (
        <Rows3 size={16} aria-hidden="true" />
      ) : (
        <Rows2 size={16} aria-hidden="true" />
      )}
    </button>
  );
}
