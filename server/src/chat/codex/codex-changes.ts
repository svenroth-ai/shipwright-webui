/*
 * codex-changes.ts — the changes of a Codex `fileChange` item in words (FR-01.86): a deletion reads as a deletion
 * and a rename names its target, on the tool row and on the permission card.
 */
import { isObject, text } from "./codex-rpc.js";

export interface FileChange { path: string; kind: "add" | "delete" | "update"; movePath: string | null }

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

/** What two lists must agree on to be the same thing to allow. */
export const changeKey = (changes: FileChange[] | null): string => JSON.stringify(changes);

/** The card of a list of changes: a deletion or a rename among them is what the title names. */
export function changeCard(changes: FileChange[]): { toolName: string; lines: string } {
  const tools = changes.map(changeTool);
  const toolName = tools.includes("Delete") ? "Delete" : tools.includes("Rename") ? "Rename" : "Edit";
  const verb = { Write: "create", Edit: "edit", Delete: "DELETE", Rename: "RENAME" } as const;
  return { toolName, lines: changes.map((c) => `${verb[changeTool(c)]} ${changePath(c)}`).join("\n") };
}
