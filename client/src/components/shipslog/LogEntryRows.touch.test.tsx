/*
 * The session state in "Recent sessions" reads like the board's on a phone or
 * tablet: plain words, never cut off, and the raw id on the desktop (FR-01.38).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../lib/externalApi";

const mode = vi.hoisted(() => ({ input: "touch" as "touch" | "mouse" }));
vi.mock("../../hooks/useWidthClass", () => ({ useWidthClass: () => "compact", useInputMode: () => mode.input }));

import { SessionEntry } from "./LogEntryRows";

const TASK = { taskId: "t1", title: "Fix it", state: "awaiting_external_start", createdAt: "2026-12-01T10:00:00Z" } as unknown as ExternalTask;

afterEach(cleanup);

describe("SessionEntry state word", () => {
  // @covers FR-01.38
  it("reads as plain words on touch and carries the shared session-state class", () => {
    mode.input = "touch";
    render(<SessionEntry task={TASK} onOpen={() => {}} index={0} />);
    const word = screen.getByTestId("shipslog-session-t1").querySelector(".sw-session-word");
    expect(word?.textContent).toBe("awaiting launch");
    expect(word?.parentElement?.getAttribute("data-state")).toBe("awaiting_external_start");
  });

  // @covers FR-01.38
  it("keeps the raw state word for a mouse", () => {
    mode.input = "mouse";
    render(<SessionEntry task={TASK} onOpen={() => {}} index={0} />);
    expect(screen.getByTestId("shipslog-session-t1").querySelector(".sw-session-word")?.textContent).toBe("awaiting_external_start");
  });
});
