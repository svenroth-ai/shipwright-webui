/*
 * The chat settings rows (FR-01.86 unit 3, E-17, E-20): which surface a task opens in (terminal or chat, on the
 * Terminal card) and, on the Claude card, the Remote Control switch, the default model and how a new chat starts.
 * Server-backed (GET/PUT /api/settings), so they are the same on every device; applied at once, no Save button.
 * Switching a stored "chat" back to "terminal" asks once, inline, because running chats are ended by it.
 */
import { useState } from "react";
import { useSettings, useSaveSettings } from "../../hooks/useSettings";
import { SegmentedControl } from "../common/SegmentedControl";
import { CLAUDE_DEFAULT_LABEL, MODEL_OPTIONS, modelLabel } from "../../lib/chatModelNames";
import type { GlobalSettings } from "../../types/settings";

type View = NonNullable<GlobalSettings["taskView"]>;
type Mode = NonNullable<GlobalSettings["chatDefaultMode"]>;

const VIEW_OPTIONS = [
  { value: "terminal" as const, label: "Terminal", testId: "settings-task-view-terminal" },
  { value: "chat" as const, label: "Chat", testId: "settings-task-view-chat" },
];

export const CHAT_MODE_OPTIONS: ReadonlyArray<{ value: Mode; label: string }> = [
  { value: "default", label: "Ask before edits" },
  { value: "acceptEdits", label: "Accept edits" },
  { value: "auto", label: "Auto" },
  { value: "plan", label: "Plan mode" },
];

/** "" stores no model: Claude's own default. A stored id that is none of the aliases gets its own segment. */
function defaultModelOptions(stored: string) {
  const known = [{ value: "", label: CLAUDE_DEFAULT_LABEL }, ...MODEL_OPTIONS.filter((o) => o.value !== null).map((o) => ({ value: o.value!, label: o.label }))];
  const all = known.some((o) => o.value === stored) ? known : [...known, { value: stored, label: modelLabel(stored) }];
  return all.map((o) => ({ ...o, testId: `settings-default-model-${o.value || "claude"}` }));
}

const help = { fontSize: "13px", color: "var(--color-muted)" } as const;
const title = { fontSize: "14px", color: "var(--color-text)" } as const;

export function TaskViewSettingRows() {
  const settings = useSettings().data;
  const save = useSaveSettings();
  const [confirmTerminal, setConfirmTerminal] = useState(false);
  const view: View = settings?.taskView === "chat" ? "chat" : "terminal";

  const chooseView = (next: View) => {
    if (next === view) return;
    if (next === "terminal") {
      setConfirmTerminal(true);
      return;
    }
    setConfirmTerminal(false);
    save.mutate({ taskView: next });
  };

  return (
    <>
      <div className="flex flex-col gap-[6px]" data-testid="settings-task-view">
        <span className="font-medium settings-label" style={title}>Open tasks as</span>
        <span style={help} data-settings-help="settings-task-view-chat">
          Chat shows a conversation in place of the terminal. Tasks on Codex or owned by an assistant always use the terminal.
        </span>
        <SegmentedControl options={VIEW_OPTIONS} value={view} onChange={chooseView} label="Open tasks as" testId="settings-task-view-control" />
        {confirmTerminal && (
          <div role="alert" className="flex flex-wrap items-center gap-2" data-testid="settings-task-view-confirm" style={help}>
            <span>Running chats will be ended.</span>
            <button type="button" className="btn-outline btn-row-level" data-testid="settings-task-view-confirm-yes" onClick={() => { setConfirmTerminal(false); save.mutate({ taskView: "terminal" }); }}>
              Switch to terminal
            </button>
            <button type="button" className="btn-outline btn-row-level" data-testid="settings-task-view-confirm-no" onClick={() => setConfirmTerminal(false)}>
              Keep chat
            </button>
          </div>
        )}
        <span style={help} data-testid="settings-task-view-scope">Applies on every device.</span>
      </div>
    </>
  );
}

export function ClaudeChatSettingRows() {
  const settings = useSettings().data;
  const save = useSaveSettings();
  const mode: Mode = settings?.chatDefaultMode ?? "default";
  const model = settings?.defaultModel ?? "";

  return (
    <>
      {settings?.taskView === "chat" && (
        <div className="flex flex-col gap-[6px]" data-testid="settings-chat-remote">
          <label className="sw-switch-row flex items-center gap-2 font-medium settings-label" style={{ ...title, minHeight: "44px" }}>
            <input type="checkbox" role="switch" className="sw-switch" checked={settings?.chatRemoteControl === true} disabled={save.isPending} aria-busy={save.isPending} data-testid="settings-chat-remote-switch" onChange={(e) => save.mutate({ chatRemoteControl: e.target.checked })} />
            Remote Control for every chat
          </label>
          <span style={help} data-settings-help="settings-chat-remote-switch" data-testid="settings-chat-remote-help">
            Makes every chat reachable from the Claude app on your phone. Switching it also changes chats that are running now and chats you switched by hand in their info panel. A chat can be switched on its own again afterwards. After a restart of the Command Center, chats that were running with Remote Control on connect again by themselves, after about half a minute; an answer that was running at the restart does not continue, and the 24 hours start again with each restart. A chat you switched by hand keeps its choice.
          </span>
        </div>
      )}
      <div className="flex flex-col gap-[6px]" data-testid="settings-default-model">
        <span className="font-medium settings-label" style={title}>Default model</span>
        <SegmentedControl options={defaultModelOptions(model)} value={model} onChange={(next) => save.mutate({ defaultModel: next })} label="Default model" testId="settings-default-model-control" />
      </div>
      <div className="flex flex-col gap-[6px]" data-testid="settings-chat-mode">
        <span className="font-medium settings-label" style={title}>New chats start in</span>
        <SegmentedControl options={CHAT_MODE_OPTIONS.map((o) => ({ ...o, testId: `settings-chat-mode-${o.value}` }))} value={mode} onChange={(next) => save.mutate({ chatDefaultMode: next })} label="New chats start in" testId="settings-chat-mode-control" />
        <span style={help} data-testid="settings-chat-mode-scope">Applies on every device.</span>
      </div>
    </>
  );
}
