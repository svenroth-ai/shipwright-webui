/*
 * AssistantSkillMd — "Edit SKILL.md" on the assistant page (FR-01.81): the
 * markdown editor dialog in plain-text mode over Leadwright's `skill show` and
 * `skill write`, the not-yet-folded learnings beside it, and the result of the
 * save below the skill's name. Plain text, because the rich-text editor
 * rewrites or drops parts of real SKILL.md files (tables, comments, XML-like
 * tags, nested lists).
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FilePen } from "lucide-react";

import { assistantKeys } from "../../../lib/assistantApi";
import { loadSkillMd, saveSkillMd, type SkillSaveResult } from "../../../lib/skillMdApi";
import { MarkdownEditorDialog } from "../../external/SmartViewer/MarkdownEditorDialog";
import type { EditorSource } from "../../external/SmartViewer/editorSource";
import { AssistantSkillSaved } from "./AssistantSkillSaved";
import { SkillLearningsAside } from "./SkillLearningsAside";

function skillSource(id: string, skill: string): EditorSource<SkillSaveResult> {
  // The name the loaded file belongs to; the save is refused if the assistant has another skill by then.
  let loaded = skill;
  return {
    title: `${skill}/SKILL.md`,
    mode: "raw",
    draftKey: `skill:${id}:${skill}`,
    load: async () => {
      const file = await loadSkillMd(id);
      loaded = file.skill;
      return { text: file.text, version: file.hash };
    },
    save: (text, version) => saveSkillMd(id, { skill: loaded, hash: version, text }),
    note: "Saving writes the skill's file through Leadwright. Nothing is committed, and Leadwright keeps no previous copy.",
    conflictNote: "The file changed since you opened it, so nothing was saved. Your draft is kept: copy it, or load the current file and put it back.",
    errorPrefix: "Not saved: ",
    reloadLabel: "Load the current file",
    savingLabel: "Saving and checking the skill (can take a few minutes)…",
  };
}

export function AssistantSkillMd({ assistantId, skill }: { assistantId: string; skill: string }) {
  // Made when the editor opens and kept until it closes: a page refresh must not reload the file under a draft.
  const [source, setSource] = useState<EditorSource<SkillSaveResult> | null>(null);
  const [result, setResult] = useState<SkillSaveResult | null>(null);
  const queryClient = useQueryClient();

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setResult(null);
          setSource(skillSource(assistantId, skill));
        }}
        data-testid="assistant-skillmd-edit"
        className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--hairline,#e0dbd4)] px-2 py-0.5 text-[12px] font-medium text-[var(--ink)] hover:opacity-80"
      >
        <FilePen size={12} aria-hidden="true" /> Edit SKILL.md
      </button>
      {source && (
        <MarkdownEditorDialog
          open
          onOpenChange={(next) => !next && setSource(null)}
          source={source}
          onSaved={(saved) => {
            setResult(saved);
            queryClient.removeQueries({ queryKey: assistantKeys.skill(assistantId) });
            void queryClient.invalidateQueries({ queryKey: assistantKeys.control(assistantId) });
          }}
          aside={<SkillLearningsAside assistantId={assistantId} />}
        />
      )}
      {result && <AssistantSkillSaved result={result} onDismiss={() => setResult(null)} />}
    </>
  );
}
