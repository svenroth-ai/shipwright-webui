import { gunzipSync } from "node:zlib";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import { sendListJson } from "./_list-response.js";

function app(state: { tasks: string[] }) {
  return new Hono().get("/l", (c) => sendListJson(c, state));
}

describe("sendListJson", () => {
  it("answers an unchanged list with a bodyless 304 and a changed one in full", async () => {
    const state = { tasks: ["a"] };
    const a = app(state);
    const first = await a.request("/l");
    const etag = first.headers.get("etag")!;
    expect(first.headers.get("cache-control")).toContain("no-cache");
    const same = await a.request("/l", { headers: { "if-none-match": etag } });
    expect(same.status).toBe(304);
    expect(await same.text()).toBe("");
    state.tasks = ["a", "b"];
    const changed = await a.request("/l", { headers: { "if-none-match": etag } });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ tasks: ["a", "b"] });
  });

  it("compresses a large body for a client that accepts gzip, only then", async () => {
    const state = { tasks: Array.from({ length: 200 }, (_, i) => `task-${i}`) };
    const a = app(state);
    const gz = await a.request("/l", { headers: { "accept-encoding": "gzip, br" } });
    expect(gz.headers.get("content-encoding")).toBe("gzip");
    expect(JSON.parse(gunzipSync(Buffer.from(await gz.arrayBuffer())).toString())).toEqual(state);
    const refused = await a.request("/l", { headers: { "accept-encoding": "gzip;q=0, br" } });
    expect(refused.headers.get("content-encoding")).toBeNull();
    const plain = await a.request("/l");
    expect(plain.headers.get("content-encoding")).toBeNull();
    expect(await plain.json()).toEqual(state);
  });
});
