import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readViewerText, SW_REFRESH_POLL_MS } from "./readViewerText";

const fetchMock = vi.fn();
const reply = (text: string, headers: Record<string, string> = {}, status = 200) =>
  new Response(text, { status, headers });
const refreshing = { "X-Sw-Refreshing": "1" };

// @covers FR-01.60
describe("the text of a viewer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.useRealTimers());

  const run = (cancelled = () => false) => {
    const shown: string[] = [];
    const done = readViewerText("p", undefined, "sw-document:audit.txt", (f) => shown.push(f.text), cancelled);
    return { shown, done };
  };

  it("shows the kept text, asks again while the read runs, then the new one", async () => {
    fetchMock
      .mockResolvedValueOnce(reply("old", refreshing))
      .mockResolvedValueOnce(reply("old", refreshing))
      .mockResolvedValueOnce(reply("new"));
    const { shown, done } = run();
    await vi.advanceTimersByTimeAsync(3 * SW_REFRESH_POLL_MS);
    await done;
    expect(shown).toEqual(["old", "old", "new"]);
    expect(String(fetchMock.mock.calls[1][0])).toContain("after=refresh");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("fails with the reason when the read it waited for failed", async () => {
    fetchMock
      .mockResolvedValueOnce(reply("old", refreshing))
      .mockResolvedValueOnce(reply(JSON.stringify({ error: "broke" }), { "content-type": "application/json" }, 502));
    const { done } = run();
    const failed = expect(done).rejects.toMatchObject({ code: "broke" });
    await vi.advanceTimersByTimeAsync(SW_REFRESH_POLL_MS);
    await failed;
  });

  it("asks once for any other file, and no more once the viewer is gone", async () => {
    fetchMock.mockResolvedValueOnce(reply("plain"));
    await run().done;
    fetchMock.mockResolvedValueOnce(reply("old", refreshing));
    let gone = false;
    const { done } = run(() => gone);
    gone = true;
    await vi.advanceTimersByTimeAsync(SW_REFRESH_POLL_MS);
    await done;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
