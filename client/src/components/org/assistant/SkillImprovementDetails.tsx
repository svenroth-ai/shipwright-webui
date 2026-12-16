import type { ImprovementAssessment, ImprovementSuggestion } from "../../../lib/skillImprovementApi";

const assessmentLabels = {
  ready: "Claude’s assessment",
  unavailable: "Claude’s assessment unavailable",
  budget: "Claude’s assessment stopped by the assistant’s budget",
  pending: "Claude’s assessment is still pending",
};

export function AssessmentNote({ assessment, hasSuggestions }: { assessment?: ImprovementAssessment; hasSuggestions: boolean }) {
  if (!assessment) return <p className="org-meta">{hasSuggestions ? "Basic suggestions are shown. Claude’s assessment was not available." : "Claude’s assessment was not available."}</p>;
  const fallback = hasSuggestions && (assessment.state === "budget" || assessment.state === "unavailable");
  return <div className="org-meta [overflow-wrap:anywhere]" role="status">
    <p>{assessmentLabels[assessment.state]}{assessment.cached ? " · saved result" : ""}.</p>
    <p>{assessment.message}</p>
    {fallback && <p>Showing basic suggestions.</p>}
  </div>;
}

export function ImprovementDetails({ suggestion }: { suggestion: ImprovementSuggestion }) {
  const { program, question, verification } = suggestion;
  return <>
    {question && <p><strong>To clarify</strong> {question}</p>}
    {verification && <p><strong>Verification</strong> {verification}</p>}
    {!suggestion.token && <p className="org-meta">{suggestion.kind === "code"
      ? "This check is advisory. It cannot be applied here." : "For review only. No automatic change is available."}</p>}
    {program && <details>
      <summary className="btn-outline btn-row-level cursor-pointer">Inspect code and tests</summary>
      <pre className="my-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{program.code}</pre>
      <ol className="list-decimal ps-5">
        {program.tests.map((test, i) => <li key={i}>
          <p>Expected: {test.expected ? "Accept" : "Refuse"}</p>
          <pre className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{test.input || "(empty input)"}</pre>
        </li>)}
      </ol>
    </details>}
  </>;
}
