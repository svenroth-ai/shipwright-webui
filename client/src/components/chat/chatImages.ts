/*
 * chatImages — attaching an image to a chat message (FR-01.86, AC-7, E-18).
 *
 * The file goes to the chat's paste route (`POST /api/chat/:taskId/paste-image`, multipart field
 * `image`, answer `{path, kind}`); the message then carries the stored path. Previews are local
 * object URLs owned by the PANE (not the composer): they survive sending and a reconnect in this
 * tab and are released when the pane unmounts. After a reload the sent image shows as an "image"
 * marker, because serving stored images back is not part of this feature.
 */
import { useEffect, useRef } from "react";

import { pasteText } from "../../lib/chatRefusalText";

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";
const TYPES = new Set(IMAGE_ACCEPT.split(","));

/** A reason in plain words when the file cannot be added, else null. Cheap checks before the upload. */
export function checkImageFile(file: { type: string; size: number }): string | null {
  if (!TYPES.has(file.type)) return pasteText("unsupported_image_type");
  if (file.size > MAX_IMAGE_BYTES) return pasteText("image_too_large");
  return null;
}

export class ChatImageError extends Error {
  constructor(readonly code: string, text: string) {
    super(text);
    this.name = "ChatImageError";
  }
}

export interface StoredImage { path: string; kind: string }

export async function uploadChatImage(taskId: string, file: File, fetchFn: typeof fetch = fetch): Promise<StoredImage> {
  const early = checkImageFile(file);
  if (early) throw new ChatImageError("rejected", early);
  const body = new FormData();
  body.append("image", file, file.name || "image");
  let res: Response;
  try {
    res = await fetchFn(`/api/chat/${encodeURIComponent(taskId)}/paste-image`, { method: "POST", body });
  } catch {
    throw new ChatImageError("network", "The image could not be sent. Check the connection and try again.");
  }
  const json = (await res.json().catch(() => null)) as { path?: unknown; kind?: unknown; error?: unknown } | null;
  if (!res.ok || typeof json?.path !== "string") {
    const code = typeof json?.error === "string" ? json.error : "internal_error";
    throw new ChatImageError(code, pasteText(code));
  }
  return { path: json.path, kind: typeof json.kind === "string" ? json.kind : "" };
}

/** The file name the server shows for a stored path (what a user item's `images` carries). */
export const imageNameOf = (path: string): string => path.replace(/^.*[\\/]/, "");

/** Local preview URLs by stored file name. */
export class ImagePreviews {
  private readonly urls = new Map<string, string>();
  /** A preview for a stored image, or null when object URLs are unavailable. */
  add(path: string, file: Blob): string | null {
    if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return null;
    const url = URL.createObjectURL(file);
    this.urls.set(imageNameOf(path), url);
    return url;
  }
  urlFor(name: string): string | undefined { return this.urls.get(name); }
  /** The draft hands a preview it made (`temp`) to the store once the upload stored the file: from here the store revokes it. */
  adopt(path: string, url: string | null): void {
    if (url) this.urls.set(imageNameOf(path), url);
  }
  /** A stored image that was never sent (removed, draft thrown away): its preview goes. */
  discard(path: string): void {
    const name = imageNameOf(path);
    this.release(this.urls.get(name));
    this.urls.delete(name);
  }
  /** A preview shown before the upload finished and released if it failed. */
  temp(file: Blob): string | null {
    return typeof URL !== "undefined" && typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : null;
  }
  release(url: string | null | undefined): void {
    if (url && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url);
  }
  revokeAll(): void {
    for (const url of this.urls.values()) this.release(url);
    this.urls.clear();
  }
}

/** One store per mounted pane, released on unmount (E-18). */
export function useImagePreviews(): ImagePreviews {
  const ref = useRef<ImagePreviews | null>(null);
  if (ref.current === null) ref.current = new ImagePreviews();
  useEffect(() => {
    const store = ref.current;
    return () => store?.revokeAll();
  }, []);
  return ref.current;
}
