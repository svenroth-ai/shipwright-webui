/*
 * chat-pictures.ts — the pictures a chat may show, as FILES in the task's own folder (FR-01.86).
 *
 * `<central data folder>/chat-pictures/<taskId>/<key>.<ext>`: never inside a repository, resolved only through
 * core/project-data-dir.ts. The key names one picture of one tool call, so a stored copy is found again by name alone.
 * A file Claude sent is read ONCE, here: path string check before any file system call, realpath, the same check again,
 * one handle (regular file, size, bytes), magic bytes. Writes are serialised per task and held under a size limit.
 */
import { createHash, randomUUID } from "node:crypto";
import { constants, statSync } from "node:fs";
import { mkdir, open, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { centralDataRoot } from "../core/project-data-dir.js";
import { MAX_IMAGE_BYTES, sniffImageKind } from "../terminal/image-paste.js";
import type { ChatDeps } from "./chat-deps.js";

export const PICTURE_NAME = /^[0-9a-f]{32}\.(png|jpg|webp|gif)$/;
export const TASK_PICTURES_LIMIT_BYTES = 200 * 1024 * 1024;
const EXTENSIONS = ["png", "jpg", "webp", "gif"] as const;
/** The longest base64 text a picture within the size limit can have (padding and line breaks included). */
const MAX_BASE64_CHARS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 * 1.05;

export type PictureDeps = Pick<ChatDeps, "getTask" | "picturesDir">;

const TASK_ID = /^[A-Za-z0-9_-]+$/;

/** The task's picture folder, under the central data root by task id alone (a task can move between projects); null for an unusable id. */
export function centralPicturesDir(task: { taskId: string }): string | null {
  // A 2.0 change's chat id (`sw:<project>:<change>`) holds colons, which no folder name may.
  const name = task.taskId.startsWith("sw:") ? task.taskId.replaceAll(":", "_") : task.taskId;
  return TASK_ID.test(name) ? path.join(centralDataRoot(), "chat-pictures", name) : null;
}

export function pictureKey(kind: "sent" | "result", sessionUuid: string, toolUseId: string, index: number): string | null {
  if (toolUseId === "") return null;
  return createHash("sha256").update(JSON.stringify([kind, sessionUuid, toolUseId, index])).digest("hex").slice(0, 32);
}

/** A Windows device in any folder, with or without an extension: the name before the first dot, trailing dots and spaces aside. */
const DEVICE_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const namesDevice = (p: string): boolean => p.split(/[\\/]/).some((segment) => DEVICE_NAME.test(segment.split(".")[0]!.replace(/[. ]+$/, "")));

/** May this path STRING be handed to the file system? No network, device, pipe or alternate-stream form. */
export function isPlainLocalPath(p: string, platform: NodeJS.Platform = process.platform): boolean {
  if (p.includes("\0")) return false;
  if (platform === "win32") return /^[A-Za-z]:[\\/]/.test(p) && !p.slice(2).includes(":") && !namesDevice(p.slice(3));
  return p.startsWith("/") && !p.startsWith("//");
}

function dirOf(deps: PictureDeps, taskId: string): string | null {
  const task = deps.getTask(taskId);
  return task === undefined ? null : deps.picturesDir(task);
}

function findIn(dir: string, key: string): string | undefined {
  return EXTENSIONS.map((ext) => `${key}.${ext}`).find((name) => {
    try {
      return statSync(path.join(dir, name)).isFile();
    } catch {
      return false;
    }
  });
}

/** The stored file of this key, if there is one. */
export function has(deps: PictureDeps, taskId: string, key: string): string | undefined {
  const dir = dirOf(deps, taskId);
  return dir === null ? undefined : findIn(dir, key);
}

/** As many bytes as the magic-byte check looks at. */
const SNIFF_BYTES = 12;

/** The bytes of a picture file Claude named, or null. One handle answers everything after the path checks. */
async function readSource(source: string): Promise<Buffer | null> {
  if (!isPlainLocalPath(source)) return null;
  const resolved = await realpath(source);
  if (!isPlainLocalPath(resolved)) return null; // a link or a mapped drive that leads to a share
  const handle = await open(resolved, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const st = await handle.stat();
    if (!st.isFile() || st.size > MAX_IMAGE_BYTES) return null;
    const bytes = Buffer.alloc(st.size);
    let read = 0;
    const readTo = async (end: number) => {
      while (read < end) {
        const { bytesRead } = await handle.read(bytes, read, end - read, read);
        if (bytesRead === 0) return;
        read += bytesRead;
      }
    };
    await readTo(Math.min(SNIFF_BYTES, st.size));
    if (sniffImageKind(bytes.subarray(0, read)) === null) return null; // no picture: the rest is never read
    await readTo(st.size);
    return bytes.subarray(0, read);
  } finally {
    await handle.close();
  }
}

const queues = new Map<string, Promise<unknown>>();
/** One writer at a time per folder, so two cannot race the size limit or a removal. */
function serial<T>(dir: string, job: () => Promise<T>): Promise<T> {
  const next = (queues.get(dir) ?? Promise.resolve()).then(job, job);
  const tail = next.catch(() => undefined);
  queues.set(dir, tail);
  void tail.then(() => { if (queues.get(dir) === tail) queues.delete(dir); });
  return next;
}

/** Remove what a process that died while writing left behind. */
async function sweepTemps(dir: string): Promise<void> {
  for (const name of await readdir(dir)) if (name.endsWith(".tmp")) await rm(path.join(dir, name), { force: true });
}

/** Do `incoming` bytes fit under the limit? With `evict` the oldest pictures go until they do; without it nothing is removed. */
async function makeRoom(dir: string, incoming: number, limit: number, evict: boolean): Promise<boolean> {
  const files: { file: string; size: number; mtimeMs: number }[] = [];
  for (const name of await readdir(dir)) {
    const file = path.join(dir, name);
    if (PICTURE_NAME.test(name)) {
      const st = await stat(file);
      files.push({ file, size: st.size, mtimeMs: st.mtimeMs });
    }
  }
  let total = files.reduce((sum, f) => sum + f.size, 0);
  for (const f of files.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
    if (total + incoming <= limit || !evict) break;
    await rm(f.file, { force: true });
    total -= f.size;
  }
  return total + incoming <= limit;
}

/** Write the bytes as the picture of `key`; the stored name, or null when they are no picture or there is no folder. */
async function store(deps: PictureDeps, taskId: string, key: string, bytes: Buffer, limit: number, evict: boolean): Promise<string | null> {
  const dir = dirOf(deps, taskId);
  const kind = sniffImageKind(bytes);
  if (dir === null || kind === null || bytes.length > MAX_IMAGE_BYTES || bytes.length > limit) return null;
  return serial(dir, async () => {
    if (deps.getTask(taskId) === undefined) return null; // deleted while the copy was under way
    const existing = findIn(dir, key);
    if (existing !== undefined) return existing;
    await mkdir(dir, { recursive: true });
    if (evict) await sweepTemps(dir);
    const name = `${key}.${kind === "jpeg" ? "jpg" : kind}`;
    const temp = path.join(dir, `.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, bytes, { flag: "wx" });
      // Only now, with the new picture safely on disk, may an old one go.
      if (!(await makeRoom(dir, bytes.length, limit, evict))) return null;
      await rename(temp, path.join(dir, name));
    } finally {
      await rm(temp, { force: true });
    }
    return name;
  });
}

/** Copy a file Claude sent into the task's folder. Refused or failed: not a picture (null). `evict`: a live copy may remove old pictures. */
export async function storeSentFile(deps: PictureDeps, taskId: string, key: string, source: string, limit = TASK_PICTURES_LIMIT_BYTES, evict = true): Promise<string | null> {
  try {
    if (dirOf(deps, taskId) === null) return null; // nowhere to store: the original is not even read
    const bytes = await readSource(source);
    return bytes === null ? null : await store(deps, taskId, key, bytes, limit, evict);
  } catch {
    return null;
  }
}

/** Store the image block of a tool result (base64); the declared media type is not trusted. */
export async function storeResultImage(deps: PictureDeps, taskId: string, key: string, data: string, limit = TASK_PICTURES_LIMIT_BYTES, evict = true): Promise<string | null> {
  try {
    if (data === "" || data.length > MAX_BASE64_CHARS) return null;
    return await store(deps, taskId, key, Buffer.from(data, "base64"), limit, evict);
  } catch {
    return null;
  }
}

/** Remove the folder of a deleted task, after any write that is under way. */
export function removeTask(dir: string): Promise<void> {
  return serial(dir, () => rm(dir, { recursive: true, force: true }));
}

/** The same by task id, for a task that goes with its project. */
export async function removeTaskPictures(taskId: string): Promise<void> {
  const dir = centralPicturesDir({ taskId });
  if (dir !== null) await removeTask(dir);
}
