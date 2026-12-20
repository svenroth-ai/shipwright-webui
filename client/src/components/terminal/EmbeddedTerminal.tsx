/*
 * EmbeddedTerminal — xterm.js terminal panel hosted in TaskDetailPage.
 *
 * Plan-D''-conform (ADR-034) + ADR-067 (shell-only whitelist) + ADR-068-A1
 * (client-side WS data-frame auto-execute). Webui spawns NO Claude process.
 *
 * Campaign C / C5 (2026-05-26) — the 1856-LOC monolith was split into a thin
 * shell + extracted modules under `client/src/components/terminal/`:
 * xtermAddons, usePasteImage, useTerminalResize, useReplayDrainGate,
 * useTerminalSizeSync, useAutoLaunch, useTerminalShellEffects, touch-scroll,
 * scroll-repaint, repaint-on-settle (data-driven smear repaint), TerminalBanners.
 * Terminal COPY is OSC 52 relay only (terminal-osc52.ts) — Claude copies its
 * own selection; the WebUI no longer intercepts Ctrl+C or auto-copies selections.
 * Hard invariants (CLAUDE.md rules 17-22): convertEol:false; no windowsMode;
 * CLAUDE_CODE_NO_FLICKER default ON; client-side WS auto-execute; no chunked replay.
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import type { Terminal } from "@xterm/xterm";
import type { FitAddon } from "@xterm/addon-fit";
import {
  useTerminalSocket,
  type TerminalOutbound,
} from "../../hooks/useTerminalSocket";
import { useLaunchCoordinator } from "../../contexts/LaunchCoordinatorContext";
import { createClipboardKeyHandler, pasteFromClipboardTap, readClipboardForPaste, readClipboardImage } from "./terminal-clipboard";
import { createOsc52ClipboardHandler } from "./terminal-osc52";
import { focusAfterTerminal, withTerminalExit } from "./terminal-exit-key";
import { TerminalSkipLink } from "./TerminalSkipLink";
import { classifyOutboundTerminalData } from "./terminal-mouse-report";
import { attachTouchScroll } from "./touch-scroll";
import { attachScrollRepaint } from "./scroll-repaint";
import { attachSettleRepaint } from "./repaint-on-settle";
import { copyText } from "../../lib/clipboard";
import { createEmbeddedXterm } from "./xtermAddons";
import { useTerminalAppearance, resolveAppearanceNow } from "./useTerminalAppearance";
import { usePasteImage } from "./usePasteImage";
import { useTerminalResize } from "./useTerminalResize";
import { useReplayDrainGate } from "./useReplayDrainGate";
import { useBackpressureResync } from "./useBackpressureResync";
import { useTerminalSizeSync } from "./useTerminalSizeSync";
import { useAutoLaunch } from "./useAutoLaunch";
import { useTakeOver } from "./useTakeOver";
import { useTerminalClipboard } from "./useTerminalClipboard";
import { useTerminalFileLinks } from "./useTerminalFileLinks";
import { useTerminalShellEffects } from "./useTerminalShellEffects";
import { useTerminalBannerState } from "./useTerminalBannerState";
import { TerminalBanners } from "./TerminalBanners";
import { TerminalKeyBar, terminalKeySequence } from "./TerminalKeyBar";
import type {
  EmbeddedTerminalHandle,
  EmbeddedTerminalProps,
} from "./EmbeddedTerminal.types";
export type {
  EmbeddedTerminalHandle,
  EmbeddedTerminalProps,
} from "./EmbeddedTerminal.types";

// Re-export gate constants (existing test imports).
export {
  REPLAY_DRAIN_TIMEOUT_MS,
  REPLAY_DRAIN_MAX_BYTES,
} from "./useReplayDrainGate";

export const EmbeddedTerminal = forwardRef<
  EmbeddedTerminalHandle,
  EmbeddedTerminalProps
>(function EmbeddedTerminal(
  {
    taskId,
    active,
    taskState,
    layoutRevision,
    socketUrlOverride,
    socketEnabled = true,
    onGitignoreSuggestion,
    onBackpressure,
    onReadyChange,
    onPasteImageError,
    onTerminalMeta,
    fileLinks,
  },
  ref,
) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const disposedRef = useRef(false);
  const settleArmRef = useRef<(() => void) | null>(null);
  const atlasHealRef = useRef<(() => void) | null>(null);
  // Shell-owned banner state (+ per-task reset) and the transient
  // clipboard-notice state (paste hints + OSC 52 copy-failed).
  const banners = useTerminalBannerState(taskId, taskState);
  const { readOnlyArmed, resetBannerDismissed, setResetBannerDismissed } = banners;
  const clip = useTerminalClipboard();

  const coord = useLaunchCoordinator();
  // Size-sync seam: gate is created pre-socket and populated post-socket.
  const syncSizeRef = useRef<(() => void) | null>(null);
  const gateOnReplaySettled = useCallback(() => syncSizeRef.current?.(), []);
  // Resync seam (iterate-2026-07-30): dropped WS bytes are never resent, so the only
  // repair is a fresh full-grid snapshot. Pre-socket → sends via ref, set post-socket.
  const resyncSendRef = useRef<((m: TerminalOutbound) => void) | null>(null);
  const resync = useBackpressureResync({ send: (m) => resyncSendRef.current?.(m), onBackpressure });
  const gate = useReplayDrainGate(termRef, disposedRef, gateOnReplaySettled, resync.requestResync);
  // iterate-2026-08-27-terminal-replay-reset-reopen-reconnect — derived
  // (not the raw `taskState` string) so the socket effect only restarts
  // on the done/launch_failed <-> live BOUNDARY, not on every ordinary
  // state tick (draft -> active -> in_progress, …). See useTerminalSocket's
  // `sessionEnded` option doc for the full "why". `taskState === undefined`
  // (a caller with no opinion on lifecycle, e.g. some test harnesses) stays
  // `undefined` rather than collapsing to `false` — the hook treats those
  // two very differently.
  const sessionEnded =
    taskState === undefined
      ? undefined
      : taskState === "done" || taskState === "launch_failed";
  const socket = useTerminalSocket({
    taskId,
    urlOverride: socketUrlOverride,
    enabled: socketEnabled,
    sessionEnded,
    onData: gate.onDataChunk,
    onReplaySnapshot: gate.onReplaySnapshot,
    onBackpressure: resync.onBackpressure,
  });
  resyncSendRef.current = socket.send;
  const { syncSizeNow, onReplaySettled } = useTerminalSizeSync({ containerRef, termRef, fitAddonRef, disposedRef, socketSend: socket.send, role: socket.role, active });
  syncSizeRef.current = onReplaySettled;
  const takeOver = useTakeOver(socket, syncSizeNow);
  const { manualSendCommand, previewCommand, handleManualSend, dismissManualSend } =
    useAutoLaunch({ taskId, taskState, socket, coord, gate, onBeforeDispatch: syncSizeNow, dispatchReady: active });

  const { uploadImage } = usePasteImage({
    taskId,
    containerRef,
    termRef,
    disposedRef,
    onGitignoreSuggestion,
    onPasteImageError,
  });
  useTerminalResize({
    containerRef,
    termRef,
    fitAddonRef,
    disposedRef,
    socketSend: socket.send,
    active,
    layoutRevision,
    settleArmRef,
    atlasHealRef,
  });
  useTerminalShellEffects({
    socket,
    active,
    termRef,
    fitAddonRef,
    disposedRef,
    setReadOnlyArmed: banners.setReadOnlyArmed,
    setReconnectingArmed: banners.setReconnectingArmed,
    onReadyChange,
    onTerminalMeta,
  });
  useTerminalAppearance(termRef, disposedRef); // live light/dark re-theme (FR-01.44)

  const readOnly = readOnlyArmed && socket.role === "reader";

  // ── Imperative ref ──
  useImperativeHandle(
    ref,
    () => ({
      focus() {
        termRef.current?.focus();
      },
      get ready() {
        return socket.ready;
      },
      get role() {
        return socket.role;
      },
    }),
    [socket.ready, socket.role],
  );

  // ── xterm mount-effect ──
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handle = createEmbeddedXterm(container, resolveAppearanceNow()); // FR-01.44 initial palette
    termRef.current = handle.term;
    fitAddonRef.current = handle.fit;
    disposedRef.current = false;
    (window as unknown as { __embeddedTerminal?: Terminal | null }).__embeddedTerminal = handle.term;

    // Ctrl+Shift+. leaves the terminal (WCAG 2.1.2, terminal-exit-key.ts); every other key is the clipboard handler's, unchanged.
    const clipKeys = createClipboardKeyHandler({ term: handle.term, isDisposed: () => disposedRef.current, notify: clip.notify, readClipboard: readClipboardForPaste, readImage: readClipboardImage, uploadImage });
    handle.term.attachCustomKeyEventHandler(withTerminalExit(clipKeys, () => focusAfterTerminal(rootRef.current)));

    // OSC 52 clipboard relay (iterate-2026-07-07) — xterm drops OSC 52 by
    // default, so Claude's copy never reached the OS clipboard. Rationale +
    // the read-DENY rule: terminal-osc52.ts header.
    handle.term.parser.registerOscHandler(
      52,
      createOsc52ClipboardHandler({
        // preserveFocus: the relay fires async (no user gesture) while the
        // terminal holds focus; without it the execCommand fallback (http path)
        // would steal keyboard focus from the terminal on every copy.
        copy: (t) => copyText(t, { preserveFocus: true }),
        isDisposed: () => disposedRef.current,
        onError: () => clip.notify("copy-failed"),
      }),
    );

    // ADR-133: touch-scroll replicates the mouse wheel (synthetic WheelEvents on
    // term.element), superseding the ADR-131/132 arrow-key path — touch-scroll.ts.
    const disposeTouchScroll = attachTouchScroll(handle.term, container);
    // Full-viewport repaint on scroll; the trailing pass ALSO heals the WebGL glyph atlas — see scroll-repaint.ts (iterate-2026-07-24).
    const disposeScrollRepaint = attachScrollRepaint(handle.term, container, () => disposedRef.current, { getHealAtlas: () => atlasHealRef.current });
    // Data-driven settle-repaint (AC-4) — heals input-area smear on a
    // Transcript→Terminal switch / return-from-home (see repaint-on-settle.ts).
    const settle = attachSettleRepaint(handle.term, () => disposedRef.current);
    settleArmRef.current = settle.arm;
    atlasHealRef.current = handle.healAtlas ?? null; // null in the DOM arm

    // Right-click drop + reader-scroll/copy "mouse" vs "data" tagging both
    // live in terminal-mouse-report.ts — see that module's header.
    const onDataDispose = handle.term.onData((data) => {
      const outbound = classifyOutboundTerminalData(data);
      if (outbound) socket.send(outbound);
    });

    return () => {
      // ADR-084 — disposedRef flipped FIRST so straggler async tails of
      // OUR code short-circuit before dereferencing nulled internals.
      disposedRef.current = true;
      // Outside the try: a throw below must NOT skip this (a trailing pass that
      // wins the race against teardown would else reach a torn-down renderer).
      atlasHealRef.current = null;
      onDataDispose.dispose();
      try {
        disposeScrollRepaint();
        disposeTouchScroll();
        settle.dispose(); settleArmRef.current = null;
      } catch {
        /* best-effort */
      }
      handle.dispose();
      termRef.current = null;
      fitAddonRef.current = null;
      (window as unknown as { __embeddedTerminal?: Terminal | null }).__embeddedTerminal = null;
    };
    // socket.send is stable via useCallback; do NOT depend on `socket`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useTerminalFileLinks(termRef, taskId, fileLinks, clip.notify); // FR-01.28, after the mount effect
  const showResetBanner =
    socket.terminalReset === true &&
    !coord.pendingLaunch &&
    !resetBannerDismissed;

  return (
    <div
      ref={rootRef}
      className="relative flex h-full min-h-0 w-full flex-col bg-[#1a1a1a] p-2"
      data-testid="embedded-terminal"
      data-ws-open={socket.open ? "true" : "false"}
      data-ws-ready={socket.ready ? "true" : "false"}
      data-role={socket.role ?? "unknown"}
    >
      <TerminalSkipLink getRoot={() => rootRef.current} />
      <TerminalBanners
        reconnecting={banners.reconnectingArmed}
        reconnectStalled={socket.reconnectStalled}
        readOnly={readOnly}
        takeOver={takeOver}
        showResetBanner={showResetBanner}
        resetScrollbackBytes={socket.scrollbackBytes}
        onDismissResetBanner={() => setResetBannerDismissed(true)}
        replayOnly={socket.replayOnly === true}
        previewCommand={previewCommand}
        manualSendCommand={manualSendCommand}
        onManualSend={handleManualSend}
        onDismissManualSend={dismissManualSend}
        clipboardNotice={clip.clipboardNotice}
        onDismissClipboardNotice={clip.dismissClipboardNotice}
      />
      <div
        ref={containerRef}
        className="min-h-0 flex-1 overflow-hidden"
        tabIndex={-1}
        data-testid="embedded-terminal-canvas"
      />
      {/* AC-3 — on-screen keys for touch devices (renders null on desktop). */}
      <TerminalKeyBar
        disabled={socket.role !== "writer"}
        onFocusTerminal={() => termRef.current?.focus()}
        onPaste={() => void pasteFromClipboardTap({ term: termRef.current, writer: socket.role === "writer", isDisposed: () => disposedRef.current, notify: clip.notify, uploadImage })}
        onKey={(k) => {
          if (socket.role !== "writer") return;
          const m = termRef.current?.modes?.applicationCursorKeysMode ?? false;
          socket.send({ type: "data", payload: terminalKeySequence(k, m) });
        }}
      />
    </div>
  );
});
