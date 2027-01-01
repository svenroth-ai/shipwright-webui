/*
 * codex-changes.ts — the changes of a Codex `fileChange` item in words (FR-01.86): a deletion reads as a deletion
 * and a rename names its target, on the tool row and on the permission card.
 */
import { CHAT_LIMITS, clipBytes } from "../chat-limits.js";
import { isObject, text } from "./codex-rpc.js";
import { visibleCommand } from "./codex-visible.js";

export interface FileChange { path: string; kind: "add" | "delete" | "update"; movePath: string | null; diff?: string }

/** The changes of a list, or null when one of them cannot be told in words (so no card may stand for it). */
export function fileChanges(changes: unknown): FileChange[] | null {
  if (!Array.isArray(changes) || changes.length === 0) return null;
  const out: FileChange[] = [];
  for (const c of changes) {
    if (!isObject(c) || !isObject(c.kind)) return null;
    const path = text(c.path);
    const kind = c.kind.type;
    const move = c.kind.move_path ?? null;
    if (!path || (kind !== "add" && kind !== "delete" && kind !== "update") || (move !== null && (typeof move !== "string" || move === ""))) return null;
    out.push({ path, kind, movePath: move as string | null });
  }
  return out;
}

export function changeTool(c: FileChange): "Write" | "Edit" | "Delete" | "Rename" {
  if (c.kind === "add") return "Write";
  if (c.kind === "delete") return "Delete";
  return c.movePath ? "Rename" : "Edit";
}

export const changePath = (c: FileChange): string => (c.movePath ? `${c.path} -> ${c.movePath}` : c.path);

const only = (o: unknown, members: string[]): boolean => isObject(o) && Object.keys(o).every((k) => members.includes(k));

/** The changes a card may stand for: none of them says more than the card can show. */
export function cardChanges(changes: unknown): FileChange[] | null {
  if (Array.isArray(changes) && !changes.every((c) => only(c, ["path", "kind", "diff"]) && only((c as { kind?: unknown }).kind, ["type", "move_path"]))) return null;
  // With what each change writes: the card shows it, and a different text is a different thing to allow.
  return fileChanges(changes)?.map((c, n) => ({ ...c, diff: text((changes as { diff?: unknown }[])[n].diff) ?? undefined })) ?? null;
}

/** What two lists must agree on to be the same thing to allow. */
export const changeKey = (changes: FileChange[] | null): string => JSON.stringify(changes);

/** What the changes write, as Codex gives it (the file for a new one, else the diff), cut at the size of a tool result. */
export function writtenBy(changes: FileChange[], show: (path: string) => string): string {
  const parts = changes.map((c) => {
    const body = c.diff === undefined ? "(Codex did not give the content)" : c.diff === "" ? "(no content)" : visibleCommand(c.diff.replace(/\r\n/g, "\n"));
    return changes.length > 1 ? `--- ${show(c.path)}\n${body}` : body;
  });
  const cut = clipBytes(parts.join("\n"), CHAT_LIMITS.toolResultBytes);
  return cut.truncated ? `${cut.text}\n[Cut off here: the rest is not shown.]` : cut.text;
}

/** The card of a list of changes: a deletion or a rename among them is what the title names. `show` writes each path. */
export function changeCard(changes: FileChange[], show: (path: string) => string): { toolName: string; lines: string } {
  const tools = changes.map(changeTool);
  const toolName = tools.includes("Delete") ? "Delete" : tools.includes("Rename") ? "Rename" : "Edit";
  const verb = { Write: "create", Edit: "edit", Delete: "DELETE", Rename: "RENAME" } as const;
  return { toolName, lines: changes.map((c) => `${verb[changeTool(c)]} ${changePath({ ...c, path: show(c.path), movePath: c.movePath === null ? null : show(c.movePath) })}`).join("\n") };
}
