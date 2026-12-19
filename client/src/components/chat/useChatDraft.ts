/*
 * useChatDraft — the unsent message: text and attached images (FR-01.86, AC-5, AC-7, E-4, E-18).
 *
 * The draft is cleared ONLY by `clear()`, which the pane calls when the server's matching `user`
 * item arrives. An error frame or a closed socket leaves it untouched, so a failed send restores
 * itself by simply not having been removed. Images upload as soon as they are added; a refused
 * file shows its reason and is dropped.
 */
import { useCallback, useRef, useState } from "react";

import { checkImageFile, uploadChatImage, type ImagePreviews } from "./chatImages";

export interface Attachment {
  key: string;
  name: string;
  /** Local preview (object URL), when the browser can make one. */
  url: string | null;
  /** The stored path once the upload finished; null while it runs. */
  path: string | null;
}

export interface ChatDraft {
  text: string;
  setText: (next: string | ((prev: string) => string)) => void;
  attachments: Attachment[];
  uploading: boolean;
  /** Why the last file was refused, in plain words. */
  imageError: string | null;
  dismissImageError: () => void;
  addFiles: (files: File[]) => void;
  remove: (key: string) => void;
  clear: () => void;
  paths: () => string[];
}

export function useChatDraft(taskId: string, previews: ImagePreviews): ChatDraft {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  const counter = useRef(0);
  const live = useRef<Attachment[]>([]);
  live.current = attachments;

  const addFiles = useCallback((files: File[]) => {
    for (const file of files) {
      const refused = checkImageFile(file);
      if (refused) { setImageError(refused); continue; }
      const key = `img-${++counter.current}`;
      const url = previews.temp(file);
      setImageError(null);
      setAttachments((a) => [...a, { key, name: file.name || "image", url, path: null }]);
      void uploadChatImage(taskId, file).then(
        (stored) => {
          previews.add(stored.path, file);
          setAttachments((a) => a.map((x) => (x.key === key ? { ...x, path: stored.path } : x)));
        },
        (err: unknown) => {
          previews.release(url);
          setImageError(err instanceof Error ? err.message : "The image could not be added.");
          setAttachments((a) => a.filter((x) => x.key !== key));
        },
      );
    }
  }, [taskId, previews]);

  const remove = useCallback((key: string) => setAttachments((a) => a.filter((x) => x.key !== key)), []);
  const clear = useCallback(() => { setText(""); setAttachments([]); setImageError(null); }, []);
  return {
    text, setText, attachments, imageError,
    uploading: attachments.some((a) => a.path === null),
    dismissImageError: () => setImageError(null),
    addFiles, remove, clear,
    paths: () => live.current.flatMap((a) => (a.path ? [a.path] : [])),
  };
}
