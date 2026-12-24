/*
 * AssistantSkillSaved — what saving the SKILL.md ended as (FR-01.81):
 * Leadwright's warnings, the skill check it ran (or why it did not), and that
 * nothing was committed. A failing check never undoes the save.
 */
import { AlertTriangle } from "lucide-react";

import type { SkillSaveResult, SkillWriteCheckView, SkillWriteWarningView } from "../../../lib/skillMdApi";

const CHECK_REASONS: Record<string, string> = {
  "skill-check-root-unset": "control checks are not set up in Leadwright",
  "skill-check-timeout": "it took longer than Leadwright waits",
  "skill-check-script-failed": "the check script failed",
  "skill-check-output-invalid": "its answer could not be read",
};

function warningText(w: SkillWriteWarningView): string {
  if (w.code === "permission-keys-changed" && w.keys.length > 0) return `What the skill is allowed to do changed: ${w.keys.join(", ")}.`;
  if (w.code === "skill-shared" && w.assistants.length > 0) return `This file is also the skill of ${w.assistants.join(", ")}; the change applies there too.`;
  return w.message;
}

function CheckResult({ check }: { check: SkillWriteCheckView }) {
  if (!check.ran) {
    const why = check.reason ? (CHECK_REASONS[check.reason] ?? check.reason) : "no reason given";
    return <p className="m-0" data-testid="skill-saved-check">The skill check did not run: {why}.</p>;
  }
  const control =
    check.underControl === null ? "" : !check.underControl ? " The skill is not under control." : check.changedSinceControl ? " Under control, but changed since then." : " The skill is under control.";
  return (
    <div data-testid="skill-saved-check">
      <p className="m-0">
        Skill check: {check.findings.length === 0 ? "no findings." : `${check.findings.length} finding${check.findings.length === 1 ? "" : "s"}.`}
        {control}
        {check.superseded && " The file changed again while the check ran."}
      </p>
      {check.findings.length > 0 && (
        <ul className="m-0 list-disc pl-5">
          {check.findings.map((f, i) => (
            <li key={i}>
              {f.limit}: {f.detail}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function headline(result: SkillSaveResult): string {
  if (result.kind === "audit-failed") return "The file was saved, but Leadwright could not write its audit line.";
  if (result.kind === "unconfirmed") return "The file holds your text. This save got no confirmation from Leadwright, so there are no warnings or check result to show.";
  return result.view.changed ? "The skill file was saved." : "Nothing changed: the file already held this text.";
}

export function AssistantSkillSaved({ result, onDismiss }: { result: SkillSaveResult; onDismiss: () => void }) {
  return (
    <div role="status" data-testid="skill-saved" className="mt-1 flex w-full flex-col gap-1 rounded-[8px] border border-[var(--hairline,#e0dbd4)] p-3 text-[12.5px] text-[var(--ink)]">
      <p className="m-0 font-medium">{headline(result)}</p>
      {result.kind === "saved" &&
        result.view.warnings.map((w, i) => (
          <p key={i} className="m-0 flex items-start gap-1.5" data-testid="skill-saved-warning">
            <AlertTriangle size={13} className="mt-0.5 shrink-0 text-[var(--warn)]" aria-hidden="true" />
            <span>{warningText(w)}</span>
          </p>
        ))}
      {result.kind === "saved" && result.view.backupDirectory && (
        <p className="m-0 [overflow-wrap:anywhere]">
          Previous instructions saved in <code>{result.view.backupDirectory}</code>. Open Skill backup to restore them.
        </p>
      )}
      {result.kind === "saved" && result.view.changed && <CheckResult check={result.view.check} />}
      <p className="m-0 text-[var(--muted)]">Nothing was committed; commit the skill folder yourself to keep a history.</p>
      <button type="button" className="self-start text-[12px] underline" onClick={onDismiss} data-testid="skill-saved-dismiss">
        Dismiss
      </button>
    </div>
  );
}
