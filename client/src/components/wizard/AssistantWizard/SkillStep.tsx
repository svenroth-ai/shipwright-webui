/*
 * Step 2 — which skill (WU 9A, AS-13). An assistant is one skill plus a few
 * settings: the skill of an existing assistant, or a skill folder given by
 * its absolute path inside Leadwright's skill roots (a skill no assistant has
 * yet). Writing a brand-new skill is out of scope for this campaign (brief 7):
 * the operator creates the folder first.
 */
import { WizardStep } from "./WizardStep";
import { isAbsolutePath, type AssistantWizardAction, type AssistantWizardAnswers, type SkillChoice } from "./assistantWizardState";

export interface ExistingAssistant {
  id: string;
  name: string;
  skill: string;
}

export function SkillStep({
  answers,
  dispatch,
  assistants,
}: {
  answers: AssistantWizardAnswers;
  dispatch: (a: AssistantWizardAction) => void;
  assistants: ExistingAssistant[];
}) {
  const choice = answers.skillChoice;
  // One option per skill (the first assistant that has it stands for it).
  const bySkill = new Map<string, ExistingAssistant>();
  for (const a of assistants) if (!bySkill.has(a.skill)) bySkill.set(a.skill, a);
  const folder = choice?.kind === "folder" ? choice.folder : "";
  const folderOk = choice?.kind === "folder" && isAbsolutePath(folder.trim());
  const canNext = choice?.kind === "assistant" || folderOk;
  const pick = (c: SkillChoice) => dispatch({ t: "pickSkill", choice: c });

  return (
    <WizardStep
      step={1}
      testId="assistant-wizard-step-skill"
      question="Which skill does the job?"
      hint="An assistant is one skill plus a few settings. Pick a skill you already use, or name a skill folder."
      onBack={() => dispatch({ t: "back" })}
      onNext={() => dispatch({ t: "next" })}
      nextDisabled={!canNext}
      blocker={choice?.kind === "folder" && !folderOk ? "The skill folder must be an absolute path." : null}
    >
      <div className="wz-opts" role="radiogroup" aria-label="Skill">
        {[...bySkill.values()].map((a) => {
          const selected = choice?.kind === "assistant" && choice.skill === a.skill;
          return (
            <button
              type="button"
              key={a.skill}
              role="radio"
              aria-checked={selected}
              className={selected ? "wz-opt sel" : "wz-opt"}
              data-testid="assistant-wizard-skill-opt"
              onClick={() => pick({ kind: "assistant", assistantId: a.id, skill: a.skill })}
            >
              <span>
                <span className="ol">/{a.skill}</span>
                <span className="od"> Used by {a.name}</span>
              </span>
            </button>
          );
        })}
        <button
          type="button"
          role="radio"
          aria-checked={choice?.kind === "folder"}
          className={choice?.kind === "folder" ? "wz-opt sel" : "wz-opt"}
          data-testid="assistant-wizard-skill-folder-opt"
          onClick={() => pick({ kind: "folder", folder })}
        >
          <span>
            <span className="ol">A skill folder</span>
            <span className="od"> A folder with a SKILL.md inside one of Leadwright&apos;s skill roots.</span>
          </span>
        </button>
      </div>
      {choice?.kind === "folder" ? (
        <>
          <label className="aw-label" htmlFor="assistant-wizard-skill-folder">
            Skill folder (absolute path)
          </label>
          <input
            id="assistant-wizard-skill-folder"
            className="wz-input wz-line"
            data-testid="assistant-wizard-skill-folder"
            placeholder="C:\skills\content-planner"
            value={folder}
            onChange={(e) => pick({ kind: "folder", folder: e.target.value })}
          />
        </>
      ) : null}
    </WizardStep>
  );
}
