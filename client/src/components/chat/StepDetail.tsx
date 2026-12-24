/*
 * StepDetail - everything known about one step (FR-01.86): what it is, its state, what was run or read, and the
 * result with a way to copy it. The same component in the info panel beside the chat and in place under the line.
 */
import { X } from "lucide-react";

import { CHAT_STUB_RESULT } from "../../types/chatWire";
import { CodeCopyButton } from "../external/CodeCopyButton";
import { AgentStepBody } from "./AgentStepBody";
import { ResultPictures } from "./ChatSentFiles";
import { inputField, toolLine } from "./chatToolSummary";
import { isAgentStep, stepState, type ToolItem } from "./stepKind";

const STATE_WORDS = { running: "Running", done: "Done", failed: "Failed", stopped: "Stopped" } as const;

const asText = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value, null, 2) ?? "");

/** The call's own words about a command, shown apart from what was run (D-a); "" for a tool whose main field this is. */
export function descriptionOf(item: Pick<ToolItem, "name" | "input">): string {
  const field = inputField(item.name);
  const main = field ? item.input[field] : undefined;
  const text = item.input.description;
  return field !== "description" && typeof main === "string" && typeof text === "string" && text.trim() !== "" ? text : "";
}

/** What was run or read, in full: the tool's own target first (the command, the path), then every other input. */
export function inputText(item: Pick<ToolItem, "name" | "input">): string {
  const field = inputField(item.name);
  const main = field ? item.input[field] : undefined;
  // An empty command beside a description falls through: the description has its own line and is not repeated here.
  if (typeof main !== "string" || (main === "" && descriptionOf(item) === "")) return Object.keys(item.input).length === 0 ? "" : asText(item.input);
  const rest = Object.entries(item.input).filter(([k]) => k !== field && !(k === "description" && descriptionOf(item) !== "")).map(([k, v]) => `${k}: ${asText(v)}`);
  return [main, rest.join("\n")].filter(Boolean).join("\n\n");
}

/** The notes about what is missing or cut; a released result has its own instead of the cut note. */
export function stepNotes(item: ToolItem): string[] {
  const released = item.result === CHAT_STUB_RESULT || item.task?.summary === CHAT_STUB_RESULT;
  return [
    ...(item.inputDropped ? ["The input was too large to keep."] : []),
    ...(stepState(item) === "running" && item.result === undefined ? ["Still running."] : []),
    ...(item.resultMissing ? ["The result is not part of this section."] : []),
    ...(released ? ["The result was released from memory to save space."] : []),
    ...(!released && item.truncated ? ["The result was cut at the size limit."] : []),
  ];
}

interface Props {
  item: ToolItem;
  /** The task of the page, when known: an agent's recent steps are read through it. */
  taskId: string | undefined;
  onClose: () => void;
}

export function StepDetail({ item, taskId, onClose }: Props) {
  const state = stepState(item);
  const agent = isAgentStep(item);
  const input = inputText(item);
  const description = descriptionOf(item);
  const result = item.result === CHAT_STUB_RESULT ? undefined : item.result;
  const label = toolLine({ ...item, status: state === "running" ? "running" : "done" });
  const pictures = item.resultPictures && <ResultPictures key={item.id} pictures={item.resultPictures} taskId={taskId} />;
  return (
    <section className="chat-detail" data-testid="chat-step-detail" aria-label="Step detail">
      <div className="chat-detail-head">
        <div>
          <h3 className="chat-detail-title">{label}</h3>
          <p className="chat-detail-meta">{item.name} &middot; <span data-state={state} data-testid="chat-step-state">{STATE_WORDS[state]}</span></p>
        </div>
        <button type="button" className="chat-detail-close" aria-label="Close step detail" onClick={onClose} data-testid="chat-step-close"><X size={14} aria-hidden="true" /></button>
      </div>
      {stepNotes(item).map((note) => <p key={note} className="chat-detail-note" data-testid="chat-step-note">{note}</p>)}
      {agent ? (
        <>{pictures}<AgentStepBody item={item} taskId={taskId} /></>
      ) : (
        <>
          {description !== "" && <p className="chat-detail-desc" data-testid="chat-step-description">{description}</p>}
          {input !== "" && <><p className="chat-detail-label">Input</p><pre className="chat-step-result" data-testid="chat-step-input">{input}</pre></>}
          {pictures}
          {result !== undefined && (
            <>
              <div className="chat-detail-row"><p className="chat-detail-label">Result</p><CodeCopyButton text={result} /></div>
              <pre className="chat-step-result" data-testid="chat-step-output" data-error={state === "failed" ? "" : undefined}>{result}</pre>
            </>
          )}
        </>
      )}
    </section>
  );
}
