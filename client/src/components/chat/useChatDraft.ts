/*
 * useChatDraft — the unsent message: text and attached images (FR-01.86, AC-5, AC-7, E-4, E-18).
 *
 * The draft loses what a send submitted ONLY through `consume(snapshot)`, which the pane calls when
 * the server's `user` item carrying the send's own id arrives. Text typed and images added after
 * the send stay. An error frame or a closed socket leaves the draft untouched. Images upload as
 * soon as they are added; a refused file shows its reason and is dropped.
 *
 * Preview URLs (R-10): `previews.temp` makes the URL; on a stored upload ownership passes to the
 * pane's store (`adopt`), on every other path (failed upload, removal, discard, unmount, a result
 * that arrives after the unmount or after the removal) the URL is revoked exactly once.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { checkImageFile, imageNameOf, uploadChatImage, type ImagePreviews } from "./chatImages";

/** The most images one send frame carries (the server refuses more). */
const MAX_ATTACHMENTS = 10;

export interface Attachment {
  key: string;
  name: string;
  /** Local preview (object URL), when the browser can make one. */
  url: string | null;
  /** The stored path once the upload finished; null while it runs. */
  path: string | null;
}

/** What one send took from the draft: the field text and the attachments, by key. */
export interface DraftSnapshot { text: string; keys: string[] }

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
  /** What a send would submit now (the field as it is, the uploaded attachments). */
  snapshot: () => DraftSnapshot;
  /** The server took the message: drop what it submitted, keep what came after. */
  consume: (submitted: DraftSnapshot) => void;
  /** Throw the whole draft away (previews that were never sent are revoked). */
  discardAll: () => void;
  paths: () => string[];
  /** Put a handed-back message in: its text before what is in the field, its stored images attached again. Returns how many images did not fit. */
  restore: (text: string, paths: string[]) => number;
}

export function useChatDraft(taskId: string, previews: ImagePreviews, initialText = "", initialImages:string[]=[]): ChatDraft {
  const [text, setText] = useState(initialText);
  const [attachments, setAttachments] = useState<Attachment[]>(() => initialImages.map(name=>({
    key:name, name, url:previews.urlFor(name) ?? null, path:name,
  })));
  const [imageError, setImageError] = useState<string | null>(null);
  const counter = useRef(0);
  const live = useRef<Attachment[]>([]);
  live.current = attachments;
  const liveText = useRef("");
  liveText.current = text;
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const a of live.current) if (a.path === null) previews.release(a.url); // still uploading: nobody owns the URL yet
    };
  }, [previews]);

  /** The preview of an attachment that was NOT sent goes: stored ones live in the store, uploading ones are the draft's. */
  const dispose = useCallback((a: Attachment) => {
    if (a.path !== null) previews.discard(a.path);
    else previews.release(a.url);
  }, [previews]);

  const addFiles = useCallback((files: File[]) => {
    for (const file of files) {
      const refused = checkImageFile(file);
      if (refused) { setImageError(refused); continue; }
      const key = `img-${++counter.current}`;
      const url = previews.temp(file);
      setImageError(null);
      setAttachments((a) => [...a, { key, name: file.name || "image", url, path: null }]);
      void uploadChatImage(taskId, file, fetch, previews.prefix).then(
        (stored) => {
          if (!mounted.current) return; // unmounted: the cleanup already revoked this URL
          if (!live.current.some((x) => x.key === key)) { previews.release(url); return; } // removed while uploading: discarded
          previews.adopt(stored.path, url);
          setAttachments((a) => a.map((x) => (x.key === key ? { ...x, path: stored.path } : x)));
        },
        (err: unknown) => {
          if (mounted.current) previews.release(url); // after the unmount the cleanup did it
          if (!mounted.current) return;
          setImageError(err instanceof Error ? err.message : "The image could not be added.");
          setAttachments((a) => a.filter((x) => x.key !== key));
        },
      );
    }
  }, [taskId, previews]);

  const remove = useCallback((key: string) => {
    const gone = live.current.find((x) => x.key === key);
    if (gone) {
      if (gone.path === null) { // the upload is still running: its result will find the key gone and release the URL itself
        live.current = live.current.filter((x) => x.key !== key);
      } else dispose(gone);
    }
    setAttachments((a) => a.filter((x) => x.key !== key));
  }, [dispose]);

  const snapshot = useCallback((): DraftSnapshot => ({
    text: liveText.current,
    keys: live.current.filter((a) => a.path !== null).map((a) => a.key),
  }), []);

  const consume = useCallback((submitted: DraftSnapshot) => {
    // Only the submitted part of the field goes: text typed after the send stays. If the field no longer starts with
    // what was sent (rewritten meanwhile), it is left alone.
    setText((now) => (now === submitted.text ? "" : now.startsWith(submitted.text) ? now.slice(submitted.text.length) : now));
    setAttachments((a) => a.filter((x) => !submitted.keys.includes(x.key))); // sent: the store keeps the previews
    setImageError(null);
  }, []);

  const discardAll = useCallback(() => {
    for (const a of live.current) {
      if (a.path === null) previews.release(a.url);
      else dispose(a);
    }
    live.current = [];
    setText(""); setAttachments([]); setImageError(null);
  }, [dispose, previews]);

  const restore = useCallback((back: string, paths: string[]): number => {
    const added = paths.slice(0, Math.max(0, MAX_ATTACHMENTS - live.current.length)).map((path) => {
      const name = imageNameOf(path);
      return { key: `img-${++counter.current}`, name, url: previews.urlFor(name) ?? null, path };
    });
    live.current = [...live.current, ...added];
    setAttachments((a) => [...a, ...added]);
    if (back !== "") setText((now) => (now.trim() === "" ? back : `${back}\n\n${now}`));
    return paths.length - added.length;
  }, [previews]);

  return {
    text, setText, restore, attachments, imageError,
    uploading: attachments.some((a) => a.path === null),
    dismissImageError: () => setImageError(null),
    addFiles, remove, snapshot, consume, discardAll,
    paths: () => live.current.flatMap((a) => (a.path ? [a.path] : [])),
  };
}
