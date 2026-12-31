/*
 * MermaidRenderer — lazy-imports mermaid, content-hash memoizes via a
 * DOM-level data-attribute (so memo survives React.StrictMode's
 * double-mount pattern), and replaces the SVG in-place on re-render.
 *
 * Lazy import: mermaid is ~1.5 MB. We `import("mermaid")` inside an
 * effect so Vite code-splits it into its own chunk. TaskDetail's entry
 * chunk stays small; users only pay for mermaid if they open a mermaid
 * document (either a `.mmd` / `.mermaid` file via SmartViewer, or a
 * `\`\`\`mermaid` fence in any markdown rendered via MarkdownText).
 *
 * Large diagrams: the box is capped in height and scrolls both ways, the view
 * starts at the first node, and it can be zoomed, dragged and widened to the
 * screen (useDiagramViewport). Over one of mermaid's limits the reason and the
 * source are shown instead.
 *
 * 2026-04-23 — iterate-20260423-mermaid-flicker-fix.
 * The previous implementation tracked the content-hash memo in a useRef
 * and cleared BOTH the container DOM and the ref in the effect cleanup.
 * React.StrictMode double-invokes effects in dev (mount → cleanup →
 * mount), so every first render went through a full re-render cycle:
 * loading → blank → loading → SVG. The fix stamps the hash onto the
 * container's `dataset.mermaidHash` — the same DOM node survives the
 * cleanup, so the second mount short-circuits once the first mount's
 * async commit lands. Cleanup now only flips the `disposed` flag.
 */

import { memo, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Loader2 } from "lucide-react";

import { DiagramToolbar } from "./DiagramToolbar";
import { useDiagramViewport, ZOOM_STEP } from "./useDiagramViewport";

interface Props {
  text: string;
  /** Optional override; falls back to `text` itself for memoisation. */
  contentHash?: string;
}

/**
 * Tiny non-cryptographic hash — FNV-1a-style, sufficient for memo keys.
 * We never use this for security, only for "did the content change".
 */
function hashSource(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Is the surface the diagram sits on dark? Walks up from `el` to the first
 * ancestor with an (at least half) opaque background — the pane's own card,
 * not just <body> — and falls back to the OS preference. Mermaid's default
 * theme is light (white/yellow), unreadable on a dark surface.
 */
export function prefersDarkSurface(el: Element | null = null): boolean {
  try {
    for (let n: Element | null = el ?? document.body; n; n = n.parentElement) {
      const bg = getComputedStyle(n).backgroundColor;
      const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(bg);
      if (m && (m[4] === undefined || Number(m[4]) >= 0.5)) {
        return (0.299 * +m[1] + 0.587 * +m[2] + 0.114 * +m[3]) / 255 < 0.5;
      }
    }
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  } catch {
    return false;
  }
}

// Distinct per call: two identical diagrams mounted in the same millisecond (the editor
// shows every mermaid block at once) must not share the id mermaid.render uses for its temp node.
let renderSeq = 0;

/** mermaid's own limits (its defaults, not raised here). */
const MAX_TEXT = 50_000;
const MAX_EDGES = 500;
const OVER_TEXT = `the diagram text is longer than ${MAX_TEXT} characters.`;
const OVER_EDGES = `the diagram has more than ${MAX_EDGES} connections.`;

function MermaidRendererImpl({ text, contentHash }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  // Wide diagrams (e.g. `flowchart LR` with many subgraphs) render at natural
  // size and scroll; "fit" squeezes them into the pane width instead.
  const [fit, setFit] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [wide, setWide] = useState<boolean>(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const sizerRef = useRef<HTMLDivElement | null>(null);
  const view = useDiagramViewport(viewportRef, sizerRef, containerRef, () => setFit(false));

  useEffect(() => {
    let disposed = false;
    const hash = contentHash ?? hashSource(text);
    const el = containerRef.current;
    if (!el) return;

    // DOM-level memo: if the container already holds a committed SVG
    // whose hash matches, nothing to do. This is the StrictMode
    // short-circuit — the second mount sees the first mount's committed
    // DOM and skips re-rendering.
    const existing = el.querySelector("svg");
    if (existing && el.dataset.mermaidHash === hash) {
      if (loading) setLoading(false);
      if (error) setError(null);
      return () => {
        disposed = true;
      };
    }

    // Fresh content (or first-ever render). Do NOT pre-clear the
    // container — innerHTML-assignment at the end replaces any prior
    // SVG in a single atomic swap, which avoids a visible "blank" frame
    // between the previous SVG and the new one. On the first render
    // the container is already empty so there's nothing to clear.
    if (!loading) setLoading(true);
    if (error) setError(null);

    // mermaid does not throw for a too long text, it draws a small note: say it here, with the source.
    if (text.length > MAX_TEXT) {
      setError(OVER_TEXT);
      setLoading(false);
      return;
    }

    const renderId = `mermaid-${hash}-${Date.now().toString(36)}-${++renderSeq}`;
    void import("mermaid")
      .then(async (mod) => {
        if (disposed) return;
        const mermaid = mod.default;
        try {
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict",
            theme: prefersDarkSurface(el) ? "dark" : "default",
            // Natural size: max-width:100% shrank wide graphs to unreadable specks.
            flowchart: { useMaxWidth: false },
            sequence: { useMaxWidth: false },
            gantt: { useMaxWidth: false },
            er: { useMaxWidth: false },
            state: { useMaxWidth: false },
            class: { useMaxWidth: false },
          });
          const { svg } = await mermaid.render(renderId, text);
          if (disposed || !containerRef.current) return;
          containerRef.current.innerHTML = svg;
          containerRef.current.dataset.mermaidHash = hash;
          view.apply(1);
          view.toStart();
          setLoading(false);
        } catch (err) {
          if (disposed) return;
          const message = err instanceof Error ? err.message : String(err);
          setError(message.startsWith("Edge limit exceeded") ? OVER_EDGES : message);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (disposed) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });

    // Minimal cleanup — only cancel the pending async. Crucially, do
    // NOT wipe the container or the dataset.mermaidHash: doing so would
    // force the StrictMode twin mount to re-render from scratch,
    // which is exactly the flicker this iterate fixes.
    return () => {
      disposed = true;
    };
    // `loading` and `error` are intentionally NOT in the dep array —
    // they're internal state this effect manages, not inputs. Including
    // them would cause the effect to re-fire on every state flip and
    // re-trigger a mermaid render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, contentHash]);

  // Full screen width: the same element goes to the browser's top layer, so nothing is drawn again.
  useEffect(() => {
    const root = rootRef.current;
    if (!wide || !root) return;
    root.setAttribute("popover", "manual");
    root.showPopover?.();
    // On the window, before any dialog around the diagram: Escape leaves the wide view only.
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      setWide(false);
    };
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("keydown", escape, true);
      if (root.isConnected && root.matches("[popover]")) root.hidePopover?.();
      root.removeAttribute("popover");
    };
  }, [wide]);

  const reset = () => {
    setFit(false);
    view.apply(1);
    view.toStart();
  };
  const toggleFit = () => {
    view.apply(1);
    setFit((v) => !v);
    viewportRef.current?.scrollTo?.(0, 0);
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return; // the browser's own zoom
    if (e.key === "+" || e.key === "=") view.zoomBy(ZOOM_STEP);
    else if (e.key === "-") view.zoomBy(1 / ZOOM_STEP);
    else if (e.key === "0") reset();
    else return;
    e.preventDefault();
  };
  const overLimit = error === OVER_TEXT || error === OVER_EDGES;

  return (
    <div
      ref={rootRef}
      className="smart-viewer-mermaid flex h-full flex-col p-1"
      style={{
        background: "var(--color-surface, #ffffff)",
        ...(wide ? { position: "fixed", inset: 0, zIndex: 100, width: "100vw", height: "100dvh", maxWidth: "none", maxHeight: "none", margin: 0, border: 0, padding: 8 } : null),
      }}
      data-testid="smart-viewer-mermaid"
    >
      {loading && !error && (
        <div
          className="flex items-center gap-2 text-[12px]"
          style={{ color: "var(--color-muted, #6b7280)" }}
          data-testid="smart-viewer-mermaid-loading"
        >
          <Loader2 size={14} className="animate-spin" aria-hidden="true" />
          Rendering diagram…
        </div>
      )}
      {error && (
        <div
          className="rounded-md border border-[var(--color-error,#DC2626)]/40 bg-[var(--color-error,#DC2626)]/10 p-3 text-[12px] whitespace-normal break-words"
          style={{ color: "var(--color-error, #DC2626)" }}
          data-testid="smart-viewer-mermaid-error"
        >
          Mermaid failed to render: {error}
        </div>
      )}
      {overLimit && (
        <div className="mt-2 max-h-[50vh] min-h-0 overflow-auto whitespace-pre rounded border p-2 font-mono text-[12px]" style={{ color: "var(--color-text, #1a1a1a)", background: "var(--color-surface, #ffffff)" }} data-testid="smart-viewer-mermaid-source">
          <code style={{ color: "inherit", background: "none" }}>{text}</code>
        </div>
      )}
      {!loading && !error && (
        <DiagramToolbar
          fit={fit}
          wide={wide}
          onZoomOut={() => view.zoomBy(1 / ZOOM_STEP)}
          onZoomIn={() => view.zoomBy(ZOOM_STEP)}
          onReset={reset}
          onFit={toggleFit}
          onWide={() => setWide((v) => !v)}
        />
      )}
      <div
        ref={viewportRef}
        className={`min-h-0 cursor-grab overflow-auto ${wide ? "flex-1" : "max-h-[75vh]"} ${error ? "hidden" : ""}`}
        style={{ touchAction: "pan-x pan-y" }}
        tabIndex={0}
        role="group"
        aria-label="Diagram"
        onKeyDown={onKeyDown}
        data-testid="smart-viewer-mermaid-viewport"
      >
        <div ref={sizerRef}>
          <div
            ref={containerRef}
            data-testid="smart-viewer-mermaid-svg"
            className={fit ? "[&_svg]:h-auto [&_svg]:max-w-full" : "[&_svg]:!max-w-none"}
          />
        </div>
      </div>
    </div>
  );
}

// 2026-04-23 — iterate-20260423-mermaid-render-loop-fix.
// Defensive React.memo. If the parent (MarkdownText inside a poll-driven
// TaskDetailPage) ever re-renders with an identical `text` prop,
// MermaidRenderer skips its body entirely. Together with the hoisted
// components object in MarkdownText, this breaks the permanent-flicker
// loop caused by the 1-Hz transcript polling cadence.
export const MermaidRenderer = memo(MermaidRendererImpl);
