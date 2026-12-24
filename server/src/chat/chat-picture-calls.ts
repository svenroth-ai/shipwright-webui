/*
 * chat-picture-calls.ts — which tool results can give pictures (FR-01.86). Pure, shared by the live reducer and the history
 * mapper so both name the same picture the same way: a send call's file paths (only after it succeeded) and the image blocks
 * a tool result carries.
 */
export const SEND_TOOL = "SendUserFile";
export const MAX_SENT_FILES = 20;
export const MAX_SENT_NAME_CHARS = 200;
export const MAX_CAPTION_CHARS = 2000;

/** What one finished tool call may still show: the files a send call named, or the image blocks of its result. */
export type PictureJob =
  | { kind: "sent"; itemId: string; toolUseId: string; paths: string[]; caption?: string }
  | { kind: "result"; itemId: string; toolUseId: string; images: string[] };

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** One entry per image block of a tool result, in order: its base64 data, or "" when the block carries none. */
export function resultImagesOf(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  return content
    .filter((b): b is Record<string, unknown> => isRec(b) && b.type === "image")
    .map((b) => (isRec(b.source) && b.source.type === "base64" && typeof b.source.data === "string" ? b.source.data : ""));
}

/** The files and caption of a send call's raw input, or null when it names no file. */
export function sendCallOf(input: unknown): { paths: string[]; caption?: string } | null {
  if (!isRec(input) || !Array.isArray(input.files)) return null;
  const paths = input.files.filter((f): f is string => typeof f === "string" && f !== "").slice(0, MAX_SENT_FILES);
  if (paths.length === 0) return null;
  const caption = typeof input.caption === "string" && input.caption.trim() !== "" ? input.caption.slice(0, MAX_CAPTION_CHARS) : undefined;
  return { paths, ...(caption !== undefined ? { caption } : {}) };
}

export const sentNameOf = (p: string): string => p.replace(/^.*[\\/]/, "").slice(0, MAX_SENT_NAME_CHARS);

/** The jobs of one tool result. `input` is the call's RAW input; a send call that failed gives no `sent`. */
export function pictureJobsOf(call: { itemId: string; toolUseId: string; name: string; input: unknown }, isError: boolean, images: string[] | undefined): PictureJob[] {
  const { itemId, toolUseId, name, input } = call;
  const jobs: PictureJob[] = [];
  const sent = name === SEND_TOOL && !isError ? sendCallOf(input) : null;
  if (sent) jobs.push({ kind: "sent", itemId, toolUseId, ...sent });
  if (images && images.length > 0) jobs.push({ kind: "result", itemId, toolUseId, images });
  return jobs;
}
