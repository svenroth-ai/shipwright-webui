/*
 * useSwDraft — the draft of the message field in a Shipwright 2.0 change: `useChatDraft`,
 * with its pictures held in the page. `sw message` takes text only and no session could
 * store an upload, so a picture stays in the field, as it was added, until it can be sent.
 */
import { useRef, useState } from "react";

import { checkImageFile, type ImagePreviews } from "./chatImages";
import { useChatDraft, type Attachment, type ChatDraft } from "./useChatDraft";

export function useSwDraft(taskId: string, previews: ImagePreviews): ChatDraft {
  const draft = useChatDraft(taskId, previews);
  const [pictures, setPictures] = useState<Attachment[]>([]);
  const [refused, setRefused] = useState<string | null>(null);
  const count = useRef(0);

  return {
    ...draft,
    attachments: pictures,
    uploading: false,
    imageError: refused,
    dismissImageError: () => setRefused(null),
    addFiles: (files) => {
      for (const file of files) {
        const why = checkImageFile(file);
        setRefused(why);
        if (why) continue;
        const key = `sw-picture-${++count.current}`;
        const url = previews.temp(file);
        previews.adopt(key, url); // the store revokes it
        setPictures((held) => [...held, { key, name: file.name || "image", url, path: key }]);
      }
    },
    remove: (key) => {
      previews.discard(key);
      setPictures((held) => held.filter((p) => p.key !== key));
    },
    paths: () => pictures.map((p) => p.key),
  };
}
