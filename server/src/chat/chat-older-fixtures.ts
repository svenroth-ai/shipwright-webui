/*
 * chat-older-fixtures.ts — a session file of invented lines on disk, for the tests of the older sections (FR-01.86). Test-only.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import type { ChatItem } from "./chat-types.js";

export const cleanup: string[] = [];
/** Call from the test file's `afterEach`. */
export const removeFiles = (): void => { while (cleanup.length) rmSync(cleanup.pop()!, { recursive: true, force: true }); };

export const json = (o: unknown) => JSON.stringify(o);
export const user = (t: string) => json({ type: "user", message: { role: "user", content: t } });
export const asst = (content: unknown[]) => json({ type: "assistant", message: { id: "m", role: "assistant", content } });
export const text = (t: string) => ({ type: "text", text: t });
export const call = (id: string) => asst([{ type: "tool_use", id, name: "Bash", input: { command: "ls" } }]);
export const result = (id: string, content: string) => json({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content }] } });

export function file(lines: string[], eol = "\n"): { path: string; size: number; offsets: number[] } {
  const dir = mkdtempSync(path.join(os.tmpdir(), "chat-older-"));
  cleanup.push(dir);
  const p = path.join(dir, "s.jsonl");
  const offsets: number[] = [];
  let at = 0;
  for (const l of lines) { offsets.push(at); at += Buffer.byteLength(l + eol, "utf8"); }
  writeFileSync(p, lines.map((l) => l + eol).join(""), "utf8");
  return { path: p, size: at, offsets };
}
export const label = (i: ChatItem): string => (i.kind === "user" || i.kind === "assistant_text" || i.kind === "notice" ? i.text : i.kind === "tool" ? `tool:${i.name}` : i.kind);
