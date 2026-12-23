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
import { SkillBackupPanel } from "./SkillBackupPanel";
import { SkillLearningsAside } from "./SkillLearningsAside";

function skillSource(id: string, skill: string, onLoaded: () => void): EditorSource<SkillSaveResult> {
  // The name the loaded file belongs to; the save is refused if the assistant has another skill by then.
  let loaded = skill;
  return {
    title: `${skill}/SKILL.md`,
    rawLabel: "Skill instructions",
    mode: "raw",
    draftKey: `skill:${id}:${skill}`,
    load: async () => {
      const file = await loadSkillMd(id);
      loaded = file.skill;
      onLoaded();
      return { text: file.text, version: file.hash };
    },
    save: (text, version) => saveSkillMd(id, { skill: loaded, hash: version, text }),
    note: "Leadwright saves a private backup before writing changes. It does not create a Git commit.",
    conflictNote: "The file changed since you opened it, so nothing was saved. Your draft is kept: copy it, or load the current file and put it back.",
    errorPrefix: "Not saved: ",
    reloadLabel: "Load the current file",
    savingLabel: "Saving and checking the skill (can take a few minutes)…",
  };
}

export function AssistantSkillMd({ assistantId, skill }: { assistantId: string; skill: string }) {
  // Made when the editor opens and kept until it closes: a page refresh must not reload the file under a draft.
  const [source, setSource] = useState<EditorSource<SkillSaveResult> | null>(null);
  const [loadedSource, setLoadedSource] = useState<EditorSource<SkillSaveResult> | null>(null);
  const [result, setResult] = useState<SkillSaveResult | null>(null);
  const queryClient = useQueryClient();

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setResult(null);
          const opened = skillSource(assistantId, skill, () => setLoadedSource(opened));
          setSource(opened);
        }}
        data-testid="assistant-skillmd-edit"
        className="ax-btn2"
      >
        <FilePen size={14} aria-hidden="true" /> Edit SKILL.md
      </button>
      {source && (
        <MarkdownEditorDialog leadwright
          open
          onOpenChange={(next) => !next && setSource(null)}
          source={source}
          onSaved={(saved) => {
            setResult(saved);
            queryClient.removeQueries({ queryKey: assistantKeys.skill(assistantId) });
            void queryClient.invalidateQueries({ queryKey: assistantKeys.overview(assistantId) });
            void queryClient.invalidateQueries({ queryKey: ["skill-backup", assistantId, skill] });
          }}
          aside={<SkillLearningsAside assistantId={assistantId}
            before={loadedSource === source && <SkillBackupPanel assistantId={assistantId} skill={skill} editing />} />}
        />
      )}
      {!source && <SkillBackupPanel assistantId={assistantId} skill={skill} />}
      {result && <AssistantSkillSaved result={result} onDismiss={() => setResult(null)} />}
    </>
  );
}
