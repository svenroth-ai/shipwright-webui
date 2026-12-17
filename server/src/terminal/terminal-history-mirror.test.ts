/*
 * FR-01.28 - a history clear wipes the live screen copy of a running terminal but keeps what the running
 * program set once (mouse reporting, bracketed paste) and the screen it is on, so the replay stays usable.
 */
import { describe, expect, it } from "vitest";
import { HeadlessMirror } from "./headless-mirror.js";
import { PtyManager, type PtyHandleApi } from "./pty-manager.js";
import { mirrorClearSequence, resetLiveMirror } from "./terminal-history.js";

const TASK = "cccccccc-0000-0000-0000-000000000001";
const OLD = "OLD_SCREEN_MARKER_7Q2X";

function mirrorWith(data: string): HeadlessMirror {
  const m = new HeadlessMirror({ taskId: TASK, cols: 80, rows: 24 });
  void m.write(data);
  return m;
}

// @covers FR-01.28
describe("clearing the live screen copy", () => {
  it("normal screen: cells and scrollback are gone, modes survive", async () => {
    const lines = Array.from({ length: 60 }, (_, i) => `${OLD} line ${i}\r\n`).join("");
    const m = mirrorWith(`\x1b[?1000h\x1b[?2004h${lines}`);
    await m.write("");
    expect(await m.serializeStable()).toContain(OLD);
    await resetLiveMirror(m);
    const after = await m.serializeStable();
    expect(after).not.toContain(OLD);
    expect(m.terminalForTesting.modes.mouseTrackingMode).toBe("vt200");
    expect(m.terminalForTesting.modes.bracketedPasteMode).toBe(true);
    expect(m.isAlternateScreen).toBe(false);
    m.dispose();
  });

  it("alternate screen: both buffers are wiped and the program stays on the alternate screen", async () => {
    const m = mirrorWith(`${OLD} behind\r\n\x1b[?1049h\x1b[?1000h${OLD} on alt\x1b[5;5Hmore ${OLD}`);
    await m.write("");
    expect(m.isAlternateScreen).toBe(true);
    await resetLiveMirror(m);
    expect(await m.serializeStable()).not.toContain(OLD);
    expect(m.isAlternateScreen).toBe(true);
    expect(m.terminalForTesting.modes.mouseTrackingMode).toBe("vt200");
    await m.write("\x1b[?1049l");
    expect(await m.serializeStable()).not.toContain(OLD); // nothing was left on the normal screen behind it
    m.dispose();
  });

  it("output arriving after the clear is kept", async () => {
    const m = mirrorWith(`${OLD}\r\n`);
    await resetLiveMirror(m);
    await m.write("FRESH_AFTER_CLEAR\r\n");
    const s = await m.serializeStable();
    expect(s).toContain("FRESH_AFTER_CLEAR");
    expect(s).not.toContain(OLD);
    m.dispose();
  });

  it("a missing mirror is a no-op and the sequence differs by screen", async () => {
    await expect(resetLiveMirror(null)).resolves.toBeUndefined();
    expect(mirrorClearSequence(true)).toContain("?1049h");
    expect(mirrorClearSequence(false)).not.toContain("?1049");
  });

  it("PtyManager.clearHistory of an unknown task does not throw", async () => {
    const mgr = new PtyManager({ spawn: () => ({}) as PtyHandleApi });
    await expect(mgr.clearHistory(TASK)).resolves.toBeUndefined();
  });
});
