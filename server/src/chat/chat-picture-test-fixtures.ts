/*
 * chat-picture-test-fixtures.ts — invented pictures and session lines for the picture tests (FR-01.86). Test-only.
 */
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { pictureKey } from "./chat-pictures.js";
import { harness, TASK_UUID, type Harness } from "./chat-test-deps.js";

export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==", "base64");
export const B64 = PNG.toString("base64");
/** A picture of exactly `size` bytes (the magic bytes are what counts). */
export const pngOf = (size: number): Buffer => Buffer.concat([PNG, Buffer.alloc(Math.max(0, size - PNG.length))]);

/** A harness with a scratch folder OUTSIDE the project folder's picture folder, holding a picture and a text file. */
export function pictureHarness(): Harness & { scratch: string; shot: string; notes: string; folder: string; files: () => string[] } {
  const h = harness();
  const scratch = path.join(h.cwd, "scratch");
  mkdirSync(scratch, { recursive: true });
  const shot = path.join(scratch, "shot.png");
  const notes = path.join(scratch, "notes.png"); // a picture's name, but text inside
  writeFileSync(shot, PNG);
  writeFileSync(notes, "just some words, not a picture");
  const folder = path.join(h.cwd, "central", "chat-pictures", "t1");
  const files = () => { try { return readdirSync(folder).sort(); } catch { return []; } };
  return Object.assign(h, { scratch, shot, notes, folder, files });
}

export const sentName = (toolUseId: string, index = 0, ext = "png") => `${pictureKey("sent", TASK_UUID, toolUseId, index)}.${ext}`;
export const resultName = (toolUseId: string, index = 0, ext = "png") => `${pictureKey("result", TASK_UUID, toolUseId, index)}.${ext}`;

export const callLine = (id: string, name: string, input: unknown) => ({ type: "assistant", message: { id: `m-${id}`, role: "assistant", content: [{ type: "tool_use", id, name, input }] } });
export const resultOf = (id: string, content: unknown = "ok", isError = false) => ({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }] } });
export const imageBlock = (data: string = B64, media = "image/png") => ({ type: "image", source: { type: "base64", media_type: media, data } });
