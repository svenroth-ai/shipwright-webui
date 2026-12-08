/*
 * AssistantAnswerLines — one line per answer a Leadwright watcher wrote into
 * this task's session (assistant-sessions WU 11, brief 4a: "shown as one line
 * in the target task's Mission activity").
 *
 * Reads GET /api/external/tasks/:id/answers (the answer route's own audit).
 * Renders nothing when there are none or the read fails, so a WebUI without
 * Leadwright (the server answers an empty list) sees nothing new. Its own
 * small poll (no query client): the Mission feed renders in places without a
 * React Query provider, and the list changes at most three times an hour.
 * Read-only: the operator answers in the terminal; nothing here writes.
 */
import { useEffect, useState } from "react";

import { EXTERNAL_API, httpJson } from "../../../lib/externalApi";
import { AssistantPill } from "../TaskCardAssistantPill";

export interface AssistantAnswerLine {
  at: string;
  assistant: string;
  kind: "menu" | "text";
  option: number | null;
  label: string | null;
  preview: string | null;
  writtenHash: string;
  landed: boolean | null;
}

export const ANSWER_LINES_POLL_MS = 15_000;

export async function fetchAssistantAnswerLines(taskId: string): Promise<AssistantAnswerLine[]> {
  const r = await httpJson<{ answers?: AssistantAnswerLine[] }>(`${EXTERNAL_API}/tasks/${encodeURIComponent(taskId)}/answers`);
  return Array.isArray(r.answers) ? r.answers : [];
}

export function useAssistantAnswerLines(taskId: string, pollMs = ANSWER_LINES_POLL_MS, active = true): AssistantAnswerLine[] {
  const [lines, setLines] = useState<AssistantAnswerLine[]>([]);
  useEffect(() => setLines([]), [taskId]); // a new task never shows the previous task's lines
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let last = "";
    const load = () =>
      fetchAssistantAnswerLines(taskId)
        .then((next) => {
          const key = JSON.stringify(next);
          if (alive && key !== last) {
            last = key;
            setLines(next);
          }
        })
        .catch(() => undefined); // a failed read shows nothing new, never an error in the feed
    void load();
    const timer = setInterval(load, pollMs);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [taskId, pollMs, active]);
  return lines;
}

function timeOf(at: string): string {
  const d = new Date(at);
  return Number.isFinite(d.getTime()) ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
}

function summaryOf(line: AssistantAnswerLine): string {
  if (line.kind === "menu") return `chose ${line.option ?? "?"}${line.label ? `. ${line.label}` : ""}`;
  return line.preview ? `“${line.preview}”` : "answered";
}

export function AssistantAnswerLines({ taskId, active = true }: { taskId: string; active?: boolean }) {
  const lines = useAssistantAnswerLines(taskId, ANSWER_LINES_POLL_MS, active);
  if (lines.length === 0) return null;
  return (
    <div className="mb-3 flex flex-col gap-1" data-testid="mission-feed-answers">
      {lines.map((line) => (
        <div key={`${line.at}-${line.writtenHash}`} className="flex min-w-0 items-center gap-2 text-[12px]" data-testid="mission-feed-answer">
          <AssistantPill name={line.assistant} label={`Answered by assistant ${line.assistant}`} />
          <span className="min-w-0 truncate" title={line.kind === "text" ? (line.preview ?? undefined) : undefined}>
            answered in this session · {timeOf(line.at)} · {summaryOf(line)}
            {line.landed === false && <span data-testid="mission-feed-answer-unconfirmed"> · not seen in the transcript</span>}
          </span>
        </div>
      ))}
    </div>
  );
}
