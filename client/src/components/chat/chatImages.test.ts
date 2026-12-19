import { afterEach, describe, expect, it, vi } from "vitest";

import { ChatImageError, ImagePreviews, MAX_IMAGE_BYTES, checkImageFile, imageNameOf, uploadChatImage } from "./chatImages";

const png = () => new File([new Uint8Array([1, 2, 3])], "a.png", { type: "image/png" });
const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
afterEach(() => vi.restoreAllMocks());

describe("uploadChatImage", () => {
  // @covers FR-01.86
  it("posts multipart field image to the chat paste route and returns the stored path", async () => {
    const f = reply(200, { path: "/x/.pastes/a.png", kind: "png" });
    await expect(uploadChatImage("t 1", png(), f)).resolves.toEqual({ path: "/x/.pastes/a.png", kind: "png" });
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/chat/t%201/paste-image");
    expect((init.body as FormData).get("image")).toBeInstanceOf(File);
  });

  // @covers FR-01.86
  it.each([
    [413, "image_too_large", "too large"],
    [400, "unsupported_image_type", "PNG, JPEG"],
    [404, "task_not_found", "no longer exists"],
    [403, "chat_disabled", "switched off"],
    [500, "weird", "could not be added"],
  ])("a refusal %s %s is shown in plain words", async (status, code, part) => {
    const err = await uploadChatImage("t", png(), reply(status, { error: code })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ChatImageError);
    expect((err as Error).message).toContain(part);
  });

  // @covers FR-01.86
  it("a wrong type or a too large file is refused before any request", async () => {
    const f = reply(200, {});
    expect(checkImageFile({ type: "text/plain", size: 1 })).toContain("PNG");
    expect(checkImageFile({ type: "image/png", size: MAX_IMAGE_BYTES + 1 })).toContain("too large");
    expect(checkImageFile({ type: "image/png", size: 10 })).toBeNull();
    await expect(uploadChatImage("t", new File(["x"], "a.txt", { type: "text/plain" }), f)).rejects.toBeInstanceOf(ChatImageError);
    expect(f).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("a network failure says so", async () => {
    const f = vi.fn(async () => { throw new Error("down"); }) as unknown as typeof fetch;
    await expect(uploadChatImage("t", png(), f)).rejects.toThrow(/connection/);
  });
});

describe("ImagePreviews (E-18)", () => {
  // @covers FR-01.86
  it("keeps previews by stored file name and releases them all", () => {
    const create = vi.fn(() => "blob:one");
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const store = new ImagePreviews();
    expect(store.add("C:\\x\\.pastes\\a.png", png())).toBe("blob:one");
    expect(imageNameOf("C:\\x\\.pastes\\a.png")).toBe("a.png");
    expect(store.urlFor("a.png")).toBe("blob:one");
    store.revokeAll();
    expect(revoke).toHaveBeenCalledWith("blob:one");
    expect(store.urlFor("a.png")).toBeUndefined();
  });
});
