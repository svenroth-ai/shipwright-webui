import { BookOpen, Eye, Sparkles, ChevronRight } from "lucide-react";

export function PurposeStep({ start, starting = false, startError = false }: { start: (mode: "watcher" | "new" | "existing") => void; starting?: boolean; startError?: boolean }) {
  return <div className="wz-left wz-block org-card aw-creator lw-task-form assistant-start" data-testid="assistant-wizard-step-purpose">
    <h1 className="wz-q">How would you like to start?</h1>
    <div className="ac-options">
      <button type="button" disabled={starting} onClick={() => start("watcher")} data-testid="assistant-wizard-watcher">
        <Eye aria-hidden="true" /><span><strong>Create a watcher</strong>
        Watch how you work across sessions or projects. Later, use what your watcher learns to build a skill for your assistant.</span><ChevronRight aria-hidden="true" />
      </button>
      <button type="button" disabled={starting} onClick={() => start("new")}>
        <Sparkles aria-hidden="true" /><span><strong>Create a new skill</strong>
        Describe the job to Claude.</span><ChevronRight aria-hidden="true" />
      </button>
      <button type="button" disabled={starting} onClick={() => start("existing")} data-testid="assistant-wizard-existing">
        <BookOpen aria-hidden="true" /><span><strong>Use an existing skill</strong>
        Choose a skill to use as it is or draft a new one from its instructions.</span><ChevronRight aria-hidden="true" />
      </button>
    </div>
    {starting && <p role="status">Opening a new Creator conversation…</p>}
    {startError && <p role="alert">Could not open a new Creator conversation. Choose Create a new skill to try again.</p>}
  </div>;
}
