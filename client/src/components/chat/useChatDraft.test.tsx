/*
 * useChatDraft.test.tsx — the unsent message and the ownership of its preview URLs (FR-01.86, AC-5, AC-7, E-4, E-18).
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ImagePreviews } from "./chatImages";
import { useChatDraft } from "./useChatDraft";

let created: string[];
let revoked: string[];
let nextUrl: number;
const file = (name: string) => new File(["x"], name, { type: "image/png" });

beforeEach(() => {
  created = []; revoked = []; nextUrl = 0;
  vi.stubGlobal("URL", Object.assign(URL, {
    createObjectURL: () => { const u = `blob:test/${++nextUrl}`; created.push(u); return u; },
    revokeObjectURL: (u: string) => { revoked.push(u); },
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function uploads() {
  const waiting: { resolve: (path: string) => void; reject: (m: string) => void }[] = [];
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((res, rej) => {
    waiting.push({
      resolve: (path) => res(new Response(JSON.stringify({ path, kind: "image/png" }), { status: 200 })),
      reject: (m) => rej(new Error(m)),
    });
  })));
  return waiting;
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("preview ownership (R-10)", () => {
  // @covers FR-01.86
  it("a successful upload hands the preview to the pane's store: not revoked, shown by name", async () => {
    const waiting = uploads();
    const previews = new ImagePreviews();
    const { result } = renderHook(() => useChatDraft("t1", previews));
    act(() => result.current.addFiles([file("a.png")]));
    expect(created).toHaveLength(1);
    waiting[0]!.resolve("/p/pasted-a.png");
    await settle();
    expect(created).toHaveLength(1); // no second URL for the same file
    expect(revoked).toEqual([]);
    expect(previews.urlFor("pasted-a.png")).toBe(created[0]);
  });

  // @covers FR-01.86
  it("removing an uploaded image, a failed upload and clearing the draft revoke exactly their URL", async () => {
    const waiting = uploads();
    const previews = new ImagePreviews();
    const { result } = renderHook(() => useChatDraft("t1", previews));
    act(() => result.current.addFiles([file("a.png"), file("b.png"), file("c.png")]));
    waiting[0]!.resolve("/p/pasted-a.png");
    waiting[1]!.reject("network");
    await settle();
    expect(revoked).toEqual([created[1]]); // b failed
    act(() => result.current.remove(result.current.attachments[0]!.key)); // a removed after upload
    expect(revoked).toEqual([created[1], created[0]]);
    expect(previews.urlFor("pasted-a.png")).toBeUndefined();
    act(() => result.current.discardAll()); // c still uploading
    expect(revoked).toContain(created[2]);
    expect(new Set(revoked).size).toBe(revoked.length); // never twice
  });

  // @covers FR-01.86
  it("unmounting revokes the URLs of images still uploading; a result after unmount is discarded", async () => {
    const waiting = uploads();
    const previews = new ImagePreviews();
    const { result, unmount } = renderHook(() => useChatDraft("t1", previews));
    act(() => result.current.addFiles([file("a.png")]));
    unmount();
    expect(revoked).toEqual([created[0]]);
    waiting[0]!.resolve("/p/pasted-a.png");
    await settle();
    expect(created).toHaveLength(1);
    expect(previews.urlFor("pasted-a.png")).toBeUndefined();
    expect(revoked).toEqual([created[0]]); // nothing revoked twice, nothing leaked
  });
});

describe("what a send consumes (R-5)", () => {
  // @covers FR-01.86
  it("consume removes the submitted text and attachments only; later typing and later images stay", async () => {
    const waiting = uploads();
    const previews = new ImagePreviews();
    const { result } = renderHook(() => useChatDraft("t1", previews));
    act(() => result.current.setText("first"));
    act(() => result.current.addFiles([file("a.png")]));
    waiting[0]!.resolve("/p/pasted-a.png");
    await settle();
    const submitted = result.current.snapshot();
    expect(submitted).toMatchObject({ text: "first", keys: [result.current.attachments[0]!.key] });
    act(() => result.current.setText("first and more"));
    act(() => result.current.addFiles([file("b.png")]));
    act(() => result.current.consume(submitted));
    expect(result.current.text).toBe(" and more");
    expect(result.current.attachments.map((a) => a.name)).toEqual(["b.png"]);
    expect(revoked).toEqual([]); // the sent image's preview lives on in the store
    expect(previews.urlFor("pasted-a.png")).toBe(created[0]);
  });

  // @covers FR-01.86
  it("consume clears everything when nothing was added after the send", () => {
    const { result } = renderHook(() => useChatDraft("t1", new ImagePreviews()));
    act(() => result.current.setText("hello"));
    act(() => result.current.consume(result.current.snapshot()));
    expect(result.current.text).toBe("");
  });

  // @covers FR-01.86
  it("a field rewritten after the send keeps the new text", () => {
    const { result } = renderHook(() => useChatDraft("t1", new ImagePreviews()));
    act(() => result.current.setText("hello"));
    const submitted = result.current.snapshot();
    act(() => result.current.setText("something else"));
    act(() => result.current.consume(submitted));
    expect(result.current.text).toBe("something else");
  });
});
