/*
 * chatRemoteApi.test.ts — the client's own check of the Remote Control address and the wire wrappers (FR-01.86, R-6).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChatRemoteHttpError, fetchChatRemote, safeRemoteUrl, setChatRemote } from "./chatRemoteApi";

afterEach(() => vi.unstubAllGlobals());
const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

describe("safeRemoteUrl", () => {
  it("accepts https and the host exactly claude.ai, nothing else", () => { // @covers FR-01.86
    const ok = "https://claude.ai/code/session_FIXTURE";
    expect(safeRemoteUrl(ok)).toBe(ok);
    for (const bad of ["https://claude.ai.evil.example/x", "http://claude.ai/x", "https://u:p@claude.ai/x", "https://claude.ai:444/x", "javascript:alert(1)", "//claude.ai/x", "", null, 3, undefined]) expect(safeRemoteUrl(bad), String(bad)).toBeNull();
  });
});

describe("wire wrappers", () => {
  it("GET reads the view and drops an address that fails the rule", async () => { // @covers FR-01.86
    vi.stubGlobal("fetch", answer(200, { state: "connected", url: "https://evil.example/x", canSwitch: true, mayBeLive: false }));
    expect(await fetchChatRemote("t 1")).toEqual({ state: "connected", url: null, canSwitch: true, mayBeLive: false });
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toBe("/api/chat/t%201/remote");
  });

  it("POST sends { enabled } as JSON and returns the new view; an unknown state reads as off", async () => { // @covers FR-01.86
    const f = answer(200, { state: "nonsense", url: null, canSwitch: true, mayBeLive: false });
    vi.stubGlobal("fetch", f);
    expect((await setChatRemote("t1", true)).state).toBe("off");
    const init = (f.mock.calls as unknown as unknown[][])[0]?.[1] as RequestInit;
    expect([init.method, init.body]).toEqual(["POST", '{"enabled":true}']);
  });

  it("an error answer throws with its status and code", async () => { // @covers FR-01.86
    vi.stubGlobal("fetch", answer(409, { error: "task_view_terminal" }));
    await expect(fetchChatRemote("t1")).rejects.toMatchObject({ status: 409, code: "task_view_terminal" });
    await expect(fetchChatRemote("t1")).rejects.toBeInstanceOf(ChatRemoteHttpError);
  });
});
