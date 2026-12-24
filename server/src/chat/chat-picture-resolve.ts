/*
 * chat-picture-resolve.ts — from picture jobs to what a tool item shows (FR-01.86): a stored copy is used by its name,
 * a missing one is made now. Used by the live reducer's sink and by both readers of the earlier conversation.
 */
import { HISTORY_TIMEOUT_MS } from "./chat-history-load.js";
import { sentNameOf, type PictureJob } from "./chat-picture-calls.js";
import { has, pictureKey, storeResultImage, storeSentFile, type PictureDeps } from "./chat-pictures.js";
import type { ChatItem } from "./chat-types.js";

/** At most this many new copies per rebuild of the earlier conversation. */
export const MAX_NEW_COPIES = 40;

export type PicturePatch = { itemId: string; patch: Partial<Extract<ChatItem, { kind: "tool" }>> };

interface Slot { file: string | null; copy?: () => Promise<string | null> }
interface Limits { maxCopies?: number; budgetMs?: number }

export async function resolvePictures(deps: PictureDeps, taskId: string, sessionUuid: string, jobs: PictureJob[], limits: Limits = {}): Promise<PicturePatch[]> {
  const slot = (job: PictureJob, index: number, value: string): Slot => {
    const key = pictureKey(job.kind, sessionUuid, job.toolUseId, index);
    if (key === null) return { file: null };
    const stored = has(deps, taskId, key);
    if (stored !== undefined) return { file: stored };
    return { file: null, copy: () => (job.kind === "sent" ? storeSentFile : storeResultImage)(deps, taskId, key, value) };
  };
  const planned = jobs.map((job) => ({ job, slots: (job.kind === "sent" ? job.paths : job.images).map((v, i) => slot(job, i, v)) }));
  const missing = planned.flatMap((p) => p.slots.filter((s) => s.copy !== undefined));
  const chosen = limits.maxCopies === undefined ? missing : missing.slice(-limits.maxCopies); // the newest ones, written oldest first

  let stopped = false;
  const run = async () => {
    for (const s of chosen) {
      if (stopped) return;
      const file = await s.copy!();
      if (!stopped) s.file = file;
    }
  };
  if (limits.budgetMs === undefined) await run();
  else {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([run(), new Promise<void>((r) => { timer = setTimeout(r, limits.budgetMs); })]); // a slow disk never holds the conversation back
    clearTimeout(timer);
    stopped = true;
  }

  return planned.map(({ job, slots }) => ({
    itemId: job.itemId,
    patch: job.kind === "sent"
      ? { sent: job.paths.map((p, i) => ({ name: sentNameOf(p), ...(slots[i]!.file !== null ? { file: slots[i]!.file! } : {}) })), ...(job.caption !== undefined ? { caption: job.caption } : {}) }
      : { resultPictures: slots.map((s) => s.file) },
  }));
}

/** The seeder and the older route: put the pictures on the freshly mapped items, BEFORE they are handed on. */
export async function commitHistoryPictures(
  deps: Partial<PictureDeps> & { historyTimeoutMs?: number },
  taskId: string,
  sessionUuid: string,
  items: ChatItem[],
  jobs: PictureJob[],
  budgetMs: number = deps.historyTimeoutMs ?? HISTORY_TIMEOUT_MS,
): Promise<void> {
  const { getTask, picturesDir } = deps;
  if (jobs.length === 0 || !getTask || !picturesDir) return;
  try {
    for (const { itemId, patch } of await resolvePictures({ getTask, picturesDir }, taskId, sessionUuid, jobs, { maxCopies: MAX_NEW_COPIES, budgetMs })) {
      const item = items.find((i) => i.id === itemId);
      if (item) Object.assign(item, patch);
    }
  } catch {
    /* the conversation is shown without pictures */
  }
}
