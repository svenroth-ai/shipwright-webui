/*
 * ChatNotice — one quiet notice line above the message field: connection lost, a refusal with
 * "Try again", the setting changed, the microphone note and "microphone blocked" (FR-01.86, AC-8,
 * AC-9, AC-10, E-3, E-10, E-20).
 */
import { X } from "lucide-react";
import type { ReactNode } from "react";

interface Props {
  level?: "info" | "warn" | "error";
  children: ReactNode;
  action?: { label: string; onClick: () => void; testId?: string };
  onDismiss?: () => void;
  testId?: string;
}

export function ChatNotice({ level = "info", children, action, onDismiss, testId = "chat-notice" }: Props) {
  return (
    <div className="chat-notice" role={level === "error" ? "alert" : "status"} data-level={level} data-testid={testId}>
      <span className="chat-notice-text">{children}</span>
      {action && <button type="button" className="chat-notice-btn" onClick={action.onClick} data-testid={action.testId ?? "chat-notice-action"}>{action.label}</button>}
      {onDismiss && (
        <button type="button" className="chat-notice-x" onClick={onDismiss} aria-label="Dismiss" data-testid="chat-notice-dismiss"><X size={14} aria-hidden="true" /></button>
      )}
    </div>
  );
}
