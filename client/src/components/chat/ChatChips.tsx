/*
 * ChatChips — the model and permission-mode controls inside the message field (FR-01.86, AC-6).
 * They show the value the ENGINE confirmed (meta), never a local guess, and are disabled while a
 * turn runs or the chat is starting. Menus sit on the app's menu layer (non-modal, no bare portal). The pills
 * show no arrow; the model pill names family and version, and so does every entry of the model menu (ChatModelMenu.tsx).
 */
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check } from "lucide-react";

import { useChatAppearanceValue } from "../../hooks/useChatAppearance";
import { menuLayer } from "../../lib/menuLayer";
import type { AssistantOptions, ChatMeta, ChatMode } from "../../types/chatWire";
import { ChatModelMenu } from "./ChatModelMenu";
import { MODE_OPTIONS, hasLiveProcess, modeLabel, modeShort, modelOptions, pillLabel } from "./chatModelMode";

export interface ManagedChatChoices {
  models: string[];
  modes: AssistantOptions["mode"][];
  selection: AssistantOptions;
  onChange: (selection: AssistantOptions) => void;
}

interface Props {
  meta: ChatMeta | null;
  managed?: ManagedChatChoices;
  unattended?: boolean;
  organizationCreator?: boolean;
  /** Both are disabled: a turn runs, the chat is starting, or the snapshot is not there yet. */
  disabled: boolean;
  /** `null` = back to the default model (only before a process exists). */
  onModel: (model: string | null) => void;
  onMode: (mode: ChatMode) => void;
}

export function ChatChips({ meta, managed, unattended, organizationCreator=false, disabled, onModel, onMode }: Props) {
  const model = managed?.selection.model ?? meta?.model ?? null;
  const mode = meta?.mode ?? null;
  // A 2.0 chat's steps each start a process of their own: nothing of an earlier one holds the model.
  const live = !unattended && hasLiveProcess(meta);
  const options = managed ? managed.models.map(value => ({value, label:pillLabel(value,undefined)})) : modelOptions(meta?.models);
  const managedModes = managed?.modes.map(value => {
    if (value==="dontAsk") return {value,label:"Discuss only",short:"Discuss",hint:"Discuss ideas. Tools remain disabled."};
    const option=MODE_OPTIONS.find(o=>o.value===value)!;
    return option;
  });
  const modeOptions = managedModes ?? MODE_OPTIONS;
  const modeText = managedModes?.find(o=>o.value===managed?.selection.mode);
  const appearance = useChatAppearanceValue(); // the menus sit outside the card: they carry the attribute themselves (E-3)
  const modelMenu = (
    <ChatModelMenu
      meta={meta} model={model} options={options} disabled={disabled} defaultBlocked={live}
      onSelect={(value) => { if (!managed) onModel(value); else if (value) managed.onChange({ ...managed.selection, model: value }); }}
    />
  );
  if(organizationCreator)return <>{modelMenu}<span className="chat-pill" aria-label="Permission mode: Discuss only">Discuss</span></>;
  if (unattended) {
    return (
      <>
        {modelMenu}
        <span className="chat-pill" aria-label="Permission mode: Unattended step" data-testid="chat-chip-mode-fixed">
          <span className="chat-chip-full">Unattended step</span><span className="chat-chip-short" aria-hidden="true">Step</span>
        </span>
      </>
    );
  }
  return (
    <>
      {modelMenu}
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <button type="button" className="chat-chip" disabled={disabled} aria-label={`Permission mode: ${modeText?.label ?? modeLabel(mode)}`} data-testid="chat-chip-mode">
            <span className="chat-chip-full">{modeText?.label ?? modeLabel(mode)}</span><span className="chat-chip-short" aria-hidden="true">{modeText?.short ?? modeShort(mode)}</span>
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal container={menuLayer()}>
          <DropdownMenu.Content className="chat-menu" data-chat-appearance={appearance} side="top" align="start" sideOffset={6} collisionPadding={8} data-testid="chat-menu-mode">
            {modeOptions.map((o) => (
              <DropdownMenu.Item key={o.value} className="chat-menu-item" onSelect={() => { if(managed) managed.onChange({...managed.selection,mode:o.value}); else if(!managed && o.value!=="dontAsk") onMode(o.value); }} data-testid="chat-menu-mode-item">
                <span className="chat-menu-check">{(managed?.selection.mode ?? mode ?? "default") === o.value && <Check size={14} aria-hidden="true" />}</span>
                <span><span className="chat-menu-label">{o.label}</span><span className="chat-menu-hint">{o.hint}</span></span>
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </>
  );
}
