import { describe, expect, it } from "vitest";

import { CHAT_ERROR_CODES } from "../types/chatWire";
import { END_TEXT, ERROR_TEXT, ORIGIN_REASON_TEXT, PASTE_TEXT, endText, errorText, parseUpgradeRefusal, pasteText } from "./chatRefusalText";

describe("refusal texts", () => {
  // @covers FR-01.86
  it("every error code has a text", () => {
    for (const code of CHAT_ERROR_CODES) expect(ERROR_TEXT[code].length).toBeGreaterThan(10);
    expect(Object.keys(ERROR_TEXT).sort()).toEqual([...CHAT_ERROR_CODES].sort());
  });

  // @covers FR-01.86
  it("every end reason has a text, tested against the list the server defines", () => {
    const reasons = ["process_ended", "closed", "idle_timeout", "server_shutdown", "bypass_detected", "chat_cli_incompatible", "task_closed", "stopped", "spawn_failed", "session_switched", "view_switched", "made_room", "task_taken"];
    expect(Object.keys(END_TEXT).sort()).toEqual([...reasons].sort());
    for (const r of reasons) expect(endText(r).length).toBeGreaterThan(10);
  });

  // @covers FR-01.86
  it("every paste-route code and every operator-guard reason has a text; unknown codes fall back", () => {
    for (const code of ["image_too_large", "unsupported_image_type", "path_guard_traversal", "path_guard_symlink_escape", "content_length_required", "invalid_multipart", "missing_image_field", "task_not_found", "task_cwd_unresolvable", "chat_disabled", "operator_route_refused", "internal_error"]) expect(PASTE_TEXT[code]).toBeTruthy();
    for (const r of ["sec_fetch_site_not_same_origin", "sec_fetch_site_missing", "origin_missing", "origin_untrusted"]) expect(ORIGIN_REASON_TEXT[r]).toBeTruthy();
    expect(errorText("from_the_future")).toBe("The chat cannot be opened right now.");
    expect(endText(undefined)).toBe("The chat has ended.");
    expect(endText("from_the_future")).toBe("The chat has ended.");
    expect(pasteText("from_the_future")).toBe("The image could not be added.");
  });
});

describe("parseUpgradeRefusal (E-3)", () => {
  // @covers FR-01.86
  it("a known refusal is final and carries its text", () => {
    expect(parseUpgradeRefusal(403, { error: "folder_not_trusted", detail: "not trusted" })).toMatchObject({ code: "folder_not_trusted", final: true });
    // The reason is not repeated in a parenthetical after the sentence.
    expect(parseUpgradeRefusal(403, { error: "folder_not_trusted", detail: "not trusted" })?.text).toBe(ERROR_TEXT.folder_not_trusted);
    expect(parseUpgradeRefusal(403, { error: "operator_route_refused", reason: "origin_untrusted" })?.text).toBe(ORIGIN_REASON_TEXT.origin_untrusted);
    expect(parseUpgradeRefusal(404, { error: "task_not_found" })?.final).toBe(true);
  });

  // @covers FR-01.86
  it("anything else is transient: success, server errors, unknown bodies", () => {
    expect(parseUpgradeRefusal(200, {})).toBeNull();
    expect(parseUpgradeRefusal(500, { error: "internal_error" })).toBeNull();
    expect(parseUpgradeRefusal(503, null)).toBeNull();
    expect(parseUpgradeRefusal(400, "text")).toBeNull();
  });
});

describe("view switch texts (unit 4, R-8, R-14)", () => {
  // @covers FR-01.86
  it("every code of the view switch has its own text, none the fallback", () => {
    for (const code of ["task_view_terminal", "view_switching", "view_switch_needs_confirm", "chat_still_running", "terminal_still_running", "view_not_saved", "task_done", "assistant_task", "codex_task", "chat_disabled"]) {
      expect(errorText(code)).not.toBe("The chat cannot be opened right now.");
    }
    expect(endText("view_switched")).toMatch(/switched to the terminal/);
  });

  // @covers FR-01.86
  it("the chat limit has its own texts: made room, taken by an assistant, too many chats", () => {
    expect(endText("made_room")).toMatch(/make room.*Send a message to continue/);
    expect(endText("task_taken")).toMatch(/no longer run as a chat \(an assistant or another runtime took it over\)/);
    expect(errorText("too_many_chats")).toMatch(/wait for one to finish or stop one/i);
  });

  // @covers FR-01.86
  it("a refused upgrade for a switched task is final, so the reconnect schedule stops", () => {
    expect(parseUpgradeRefusal(409, { error: "task_view_terminal" })).toMatchObject({ code: "task_view_terminal", final: true });
  });
});
