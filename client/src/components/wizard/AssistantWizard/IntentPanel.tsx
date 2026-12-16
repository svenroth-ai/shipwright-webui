/*
 * IntentPanel — what the skill does, in the skill check's own terms (WU 9A,
 * AS-13, mockup 9 step 3): purpose (at most 80 words), CAP-n, SCN-n, and the
 * NG-n "it must never" list the operator ticks to keep. Read-only when no
 * `onToggle` is given (the intent task's result).
 */
import type { IntentView } from "../../../lib/assistantWizardApi";

interface IntentPanelProps {
  intent: IntentView;
  kept?: readonly string[];
  onToggle?: (id: string, keep: boolean) => void;
  testId: string;
}

export function intentSourceLabel(intent: IntentView): string {
  if (intent.source === "derived") return "Derived from the skill · awaiting confirmation";
  if (intent.source === "written") return intent.confirmed === true ? "Confirmed intent" : "Written intent awaiting confirmation";
  return "Confirmation not available";
}

export function IntentPanel({ intent, kept = [], onToggle, testId }: IntentPanelProps) {
  return (
    <section className="aw-int" data-testid={testId} aria-label="What the skill does">
      <p className="aw-int-p">
        <b>Purpose</b> {intent.purpose || <span className="aw-muted">(none written)</span>}
      </p>
      <p className="aw-muted">{intentSourceLabel(intent)}</p>
      <details>
        <summary className="btn-outline btn-row-level cursor-pointer">Capabilities, examples and limits</summary>
      <div className="aw-int-g">
        <div>
          <h3>It can</h3>
          <ul>
            {intent.capabilities.map((c) => (
              <li key={c.id} className="aw-int-i">
                <code>{c.id}</code> <span>{c.text}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3>Scenarios</h3>
          <ul>
            {intent.scenarios.map((s) => (
              <li key={s.id} className="aw-int-i">
                <code>{s.id}</code> <span>{s.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {intent.nonGoals.length > 0 ? (
        <div>
          <h3>
            It must never {onToggle ? <span className="aw-muted">tick the ones to keep (Leadwright does not store these choices yet)</span> : null}
          </h3>
          <ul>
            {intent.nonGoals.map((n) => (
              <li key={n.id} className="aw-int-i">
                {onToggle ? (
                  <label>
                    <input
                      type="checkbox"
                      data-testid={`assistant-wizard-ng-${n.id}`}
                      checked={kept.includes(n.id)}
                      onChange={(e) => onToggle(n.id, e.target.checked)}
                    />{" "}
                    <code>{n.id}</code> <span>{n.text}</span>
                  </label>
                ) : (
                  <>
                    <code>{n.id}</code> <span>{n.text}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      </details>
    </section>
  );
}
