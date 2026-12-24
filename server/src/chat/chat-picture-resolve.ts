/*
 * chat-picture-resolve.ts — from picture jobs to what a tool item shows (FR-01.86): a stored copy is used by its name,
 * a missing one is made now. Used by the live reducer's sink and by both readers of the earlier conversation.
 */
import { sentNameOf, type PictureJob } from "./chat-picture-calls.js";
import { has, pictureKey, storeResultImage, storeSentFile, TASK_PICTURES_LIMIT_BYTES, type PictureDeps } from "./chat-pictures.js";
import type { ChatItem } from "./chat-types.js";

/** At most this many new copies per rebuild of the earlier conversation. */
export const MAX_NEW_COPIES = 40;
/** How long an open of the conversation waits for copies; what misses it is a name line and is tried at the next rebuild. */
export const FIRST_OPEN_COPY_BUDGET_MS = 1_000;

export type PicturePatch = { itemId: string; patch: Partial<Extract<ChatItem, { kind: "tool" }>> };

interface Slot { file: string | null; copy?: () => Promise<string | null> }
/** `evict`: may a copy remove the oldest pictures to fit (a live one, the default)? A rebuild never does. */
interface Limits { maxCopies?: number; budgetMs?: number; evict?: boolean }

export async function resolvePictures(source: PictureDeps, taskId: string, sessionUuid: string, jobs: PictureJob[], limits: Limits = {}): Promise<PicturePatch[]> {
  const task = source.getTask(taskId);
  let dir: string | null = null; // asked once per call
  try {
    if (task !== undefined) dir = source.picturesDir(task) ?? null;
  } catch {
    /* no folder: every picture falls back to its name line */
  }
  const deps: PictureDeps = { getTask: source.getTask, picturesDir: () => dir };
  const slot = (job: PictureJob, index: number, value: string): Slot => {
    const key = pictureKey(job.kind, sessionUuid, job.toolUseId, index);
    if (key === null) return { file: null };
    const stored = has(deps, taskId, key);
    if (stored !== undefined) return { file: stored };
    return { file: null, copy: () => (job.kind === "sent" ? storeSentFile : storeResultImage)(deps, taskId, key, value, TASK_PICTURES_LIMIT_BYTES, limits.evict ?? true) };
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
  // A picture found or written above may be gone by now (a live copy made room): no item names a file that is not there.
  for (const s of planned.flatMap((p) => p.slots)) if (s.file !== null) s.file = has(deps, taskId, s.file.slice(0, 32)) ?? null;

  return planned.map(({ job, slots }) => ({
    itemId: job.itemId,
    patch: job.kind === "sent"
      ? { sent: job.paths.map((p, i) => ({ name: sentNameOf(p), ...(slots[i]!.file !== null ? { file: slots[i]!.file! } : {}) })), ...(job.caption !== undefined ? { caption: job.caption } : {}) }
      : { resultPictures: slots.map((s) => s.file) },
  }));
}

/** The seeder and the older route: put the pictures on the freshly mapped items, BEFORE they are handed on. */
export async function commitHistoryPictures(
  deps: Partial<PictureDeps>,
  taskId: string,
  sessionUuid: string,
  items: ChatItem[],
  jobs: PictureJob[],
  budgetMs: number = FIRST_OPEN_COPY_BUDGET_MS,
): Promise<void> {
  const { getTask, picturesDir } = deps;
  if (jobs.length === 0 || !getTask || !picturesDir) return;
  try {
    for (const { itemId, patch } of await resolvePictures({ getTask, picturesDir }, taskId, sessionUuid, jobs, { maxCopies: MAX_NEW_COPIES, budgetMs, evict: false })) {
      const item = items.find((i) => i.id === itemId);
      if (item) Object.assign(item, patch);
    }
  } catch {
    /* the conversation is shown without pictures */
  }
}
