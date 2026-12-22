/*
 * chatRemoteApi.test.ts — the wire wrappers of Remote Control; the address is never read (FR-01.86, R-4).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChatRemoteHttpError, fetchChatRemote, setChatRemote } from "./chatRemoteApi";

afterEach(() => vi.unstubAllGlobals());
const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

describe("wire wrappers", () => {
  it("GET reads the view, never an address, and computes on when the server sent none", async () => { // @covers FR-01.86
    vi.stubGlobal("fetch", answer(200, { state: "connected", url: "https://evil.example/x", canSwitch: true, mayBeLive: false, pending: true, own: true }));
    expect(await fetchChatRemote("t 1")).toEqual({ state: "connected", canSwitch: true, mayBeLive: false, on: true, pending: true, own: true, canConnect: false });
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toBe("/api/chat/t%201/remote");
  });

  it("POST sends { enabled } as JSON and returns the new view; an unknown state reads as off", async () => { // @covers FR-01.86
    const f = answer(200, { state: "nonsense", canSwitch: true, mayBeLive: false });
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

  it("'connect' posts { connect: true } and no enabled field", async () => { // @covers FR-01.86
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ state: "connecting" }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await setChatRemote("t1", "connect");
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.body).toBe('{"connect":true}');
  });
});
