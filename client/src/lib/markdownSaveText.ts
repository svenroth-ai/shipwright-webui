/*
 * markdownSaveText.ts — the file text the rich editor's Save writes (FR-01.35,
 * iterate-2026-12-07-markdown-save-fidelity). The one entry the dialog calls:
 * unchanged blocks keep their original bytes (markdownBlockPreserve.ts), and the
 * result is used only if it reads back as the edited document. Otherwise the
 * editor's own output is returned, with untouched tables restored; the pre-save
 * diff shows it.
 */
import { Editor } from "@tiptap/core";

import { mergeUntouchedBlocks } from "./markdownBlockPreserve";
import { composeMarkdownEnvelope, type MarkdownEnvelope } from "./markdownEnvelope";
import { restoreUntouchedTables } from "./markdownTablePreserve";
import { buildEditorExtensions, serializeEditorMarkdown } from "./markdownTiptap";

/**
 * @param file     the whole file as loaded
 * @param env      its envelope (`splitMarkdownEnvelope(file)`)
 * @param baseline the editor's serialization right after loading `env.core`
 * @param current  the editor's serialization now
 */
export function markdownSaveText(file: string, env: MarkdownEnvelope, baseline: string, current: string): string {
  if (current === baseline) return file;

  let scratch: Editor | null = null;
  try {
    const editor = (scratch = new Editor({ extensions: buildEditorExtensions() }));
    const seen = new Map<string, string>();
    const normalize = (markdown: string): string => {
      let out = seen.get(markdown);
      if (out === undefined) {
        editor.commands.setContent(markdown, { emitUpdate: false });
        seen.set(markdown, (out = serializeEditorMarkdown(editor)));
      }
      return out;
    };
    const body = mergeUntouchedBlocks(env.core, baseline, current, normalize, env.eol);
    if (body !== null) {
      // It must read back as the live document (`current`), or at least as the
      // editor's own output would; the latter differs where that output is not
      // stable when read again.
      const read = normalize(body.replace(/\r/g, ""));
      if (read === current || read === normalize(current)) return env.prefix + body + env.suffix;
    }
  } catch (err) {
    console.warn("markdown save: keeping the editor's output", err);
  } finally {
    scratch?.destroy();
  }
  return composeMarkdownEnvelope(env, restoreUntouchedTables(env.core, baseline, current));
}
