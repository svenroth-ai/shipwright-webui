/*
 * Step 2 — which skill (WU 9A, AS-13). An assistant is one skill plus a few
 * settings: the skill of an existing assistant, or a skill folder given by
 * its absolute path inside Leadwright's skill roots (a skill no assistant has
 * yet). The picker itself (`SkillPicker`)
 * is shared with the assistant page's skill Edit (WU 9B).
 */
import { WizardStep } from "./WizardStep";
import { useQuery } from "@tanstack/react-query";
import { fetchOrgOnboarding } from "../../../lib/assistantWizardApi";
import { isAbsolutePath, type AssistantWizardAction, type AssistantWizardAnswers, type SkillChoice } from "./assistantWizardState";

export interface ExistingAssistant {
  id: string;
  name: string;
  skill: string;
}

/** The skills to pick from (one option per skill) and the folder field. */
export function SkillPicker({
  choice,
  onPick,
  assistants,
}: {
  choice: SkillChoice | null;
  onPick: (c: SkillChoice) => void;
  assistants: ExistingAssistant[];
}) {
  // One option per skill (the first assistant that has it stands for it).
  const bySkill = new Map<string, ExistingAssistant>();
  for (const a of assistants) if (!bySkill.has(a.skill)) bySkill.set(a.skill, a);
  const folder = choice?.kind === "folder" ? choice.folder : "";
  return (
    <>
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
              onClick={() => onPick({ kind: "assistant", assistantId: a.id, skill: a.skill })}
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
          onClick={() => onPick({ kind: "folder", folder })}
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
            onChange={(e) => onPick({ kind: "folder", folder: e.target.value })}
          />
        </>
      ) : null}
    </>
  );
}

/** A choice the skill check can run on: another assistant's skill, or an absolute folder. */
export function skillChoiceReady(choice: SkillChoice | null): boolean {
  return choice?.kind === "assistant" || (choice?.kind === "folder" && isAbsolutePath(choice.folder.trim()));
}

export function SkillStep({
  answers,
  onTailor,
  dispatch,
  assistants,
}: {
  answers: AssistantWizardAnswers;
  onTailor: (base: string) => void;
  dispatch: (a: AssistantWizardAction) => void;
  assistants: ExistingAssistant[];
}) {
  const choice = answers.skillChoice;
  const canNext = skillChoiceReady(choice);
  const install = useQuery({ queryKey: ["org-onboarding"], queryFn: fetchOrgOnboarding, retry: false });
  const observer = install.data?.observerSkill;

  return (
    <WizardStep
      step={1}
      testId="assistant-wizard-step-skill"
      question="Which skill does the job?"
      hint="An assistant is one skill plus a few settings. Pick a skill you already use, or name a skill folder."
      onBack={() => dispatch({ t: "back" })}
      onNext={() => dispatch({ t: "next" })}
      nextDisabled={!canNext}
      blocker={choice?.kind === "folder" && !canNext ? "The skill folder must be an absolute path." : null}
    >
      {observer && <button type="button" className="btn-outline" onClick={() => dispatch({ t: "pickSkill", choice: { kind: "folder", folder: observer } })}>Use the installed Observer skill</button>}
      <SkillPicker choice={choice} onPick={(c) => dispatch({ t: "pickSkill", choice: c })} assistants={assistants} />
      {canNext && choice && <button type="button" className="btn-outline mt-3"
        onClick={() => onTailor(choice.kind === "assistant" ? choice.skill : choice.folder.trim())}>Tailor a copy with Claude</button>}
    </WizardStep>
  );
}
