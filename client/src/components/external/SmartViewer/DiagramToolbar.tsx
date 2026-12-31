/* The controls above a drawn diagram: zoom out, zoom in, reset, fit to width, full screen width. */
import type { ButtonHTMLAttributes } from "react";
import { Expand, Maximize2, Minimize2, RotateCcw, Shrink, ZoomIn, ZoomOut } from "lucide-react";

function Control(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className="inline-flex items-center justify-center gap-1 rounded border px-2 py-0.5 text-[12px] [@media(pointer:coarse)]:min-h-10 [@media(pointer:coarse)]:min-w-10"
      style={{ color: "var(--color-muted, #6b7280)", borderColor: "currentColor" }}
      {...props}
    />
  );
}

interface Props {
  fit: boolean;
  wide: boolean;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onReset: () => void;
  onFit: () => void;
  onWide: () => void;
}

export function DiagramToolbar({ fit, wide, onZoomOut, onZoomIn, onReset, onFit, onWide }: Props) {
  const wideLabel = wide ? "Leave full screen width" : "Full screen width";
  return (
    <div className="mb-2 flex shrink-0 flex-wrap gap-1.5">
      <Control onClick={onZoomOut} aria-label="Zoom out" title="Zoom out (-)" data-testid="smart-viewer-mermaid-zoom-out">
        <ZoomOut size={12} aria-hidden="true" />
      </Control>
      <Control onClick={onZoomIn} aria-label="Zoom in" title="Zoom in (+, or Ctrl and wheel)" data-testid="smart-viewer-mermaid-zoom-in">
        <ZoomIn size={12} aria-hidden="true" />
      </Control>
      <Control onClick={onReset} aria-label="Reset view" title="Reset view (0)" data-testid="smart-viewer-mermaid-reset">
        <RotateCcw size={12} aria-hidden="true" />
      </Control>
      <Control onClick={onFit} aria-pressed={fit} data-testid="smart-viewer-mermaid-fit">
        {fit ? <Minimize2 size={12} aria-hidden="true" /> : <Maximize2 size={12} aria-hidden="true" />}
        Fit to width
      </Control>
      <Control onClick={onWide} aria-label={wideLabel} title={wideLabel} aria-pressed={wide} data-testid="smart-viewer-mermaid-wide">
        {wide ? <Shrink size={12} aria-hidden="true" /> : <Expand size={12} aria-hidden="true" />}
      </Control>
    </div>
  );
}
