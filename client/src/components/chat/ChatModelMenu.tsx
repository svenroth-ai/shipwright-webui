/*
 * ChatModelMenu — the model pill of the message field and its menu (FR-01.86, AC-6). "Default" stands for the
 * WebUI's `defaultModel` (Settings), else the server's own default, else what the CLI calls its default; the menu
 * names that model and changes the setting. Without a query client (a bare mount) the setting is not read.
 */
import { useContext, useEffect, useRef, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { QueryClientContext } from "@tanstack/react-query";
import { Check } from "lucide-react";

import { useChatAppearanceValue } from "../../hooks/useChatAppearance";
import { useSaveSettings, useSettings } from "../../hooks/useSettings";
import { menuLayer } from "../../lib/menuLayer";
import type { ChatMeta } from "../../types/chatWire";
import { CLAUDE_DEFAULT_LABEL, modelChecked, modelOptionLabel, modelOptions, modelShort, pillLabel, pillModel, type ModelOption } from "./chatModelMode";

interface Props {
  meta: ChatMeta | null;
  /** The chat's own model; null: "Default". */
  model: string | null;
  options: ModelOption[];
  disabled: boolean;
  /** "Default" cannot be chosen now: a running process keeps its model. */
  defaultBlocked: boolean;
  onSelect: (value: string | null) => void;
}

interface Setting { value: string; save: (value: string) => void }

export function ChatModelMenu(props: Props) {
  return useContext(QueryClientContext) ? <WithSetting {...props} /> : <ModelMenu {...props} />;
}

function WithSetting(props: Props) {
  const value = useSettings().data?.defaultModel ?? "";
  const save = useSaveSettings();
  return <ModelMenu {...props} setting={{ value, save: (defaultModel) => save.mutate({ defaultModel }) }} />;
}

function ModelMenu({ meta, model, options, disabled, defaultBlocked, onSelect, setting }: Props & { setting?: Setting }) {
  const appearance = useChatAppearanceValue(); // the menu sits outside the card: it carries the attribute itself (E-3)
  const [choosingDefault, setChoosingDefault] = useState(false);
  const firstDefault = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (choosingDefault) firstDefault.current?.focus(); }, [choosingDefault]);
  const preferred = setting?.value || meta?.hostDefaultModel || null;
  const shown = model || preferred;
  const pill = pillLabel(shown, meta?.models);
  const standsFor = pillLabel(preferred, meta?.models);
  const aliases = modelOptions(meta?.models).filter((o) => o.value !== null);
  return (
    <DropdownMenu.Root modal={false} onOpenChange={() => setChoosingDefault(false)}>
      <DropdownMenu.Trigger asChild>
        <button type="button" className="chat-chip" disabled={disabled} aria-label={`Model: ${pill}`} data-testid="chat-chip-model">
          <span className="chat-chip-full">{pill}</span><span className="chat-chip-short" aria-hidden="true">{modelShort(pillModel(shown, meta?.models))}</span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={menuLayer()}>
        <DropdownMenu.Content className="chat-menu" data-chat-appearance={appearance} side="top" align="start" sideOffset={6} collisionPadding={8} data-testid="chat-menu-model">
          {choosingDefault && setting ? (
            <>
              <DropdownMenu.Label className="chat-menu-heading">Default model</DropdownMenu.Label>
              {[{ value: "", label: CLAUDE_DEFAULT_LABEL }, ...aliases.map((o) => ({ value: o.value!, label: modelOptionLabel(o, meta?.models) }))].map((o, i) => (
                <DropdownMenu.Item key={o.value} ref={i === 0 ? firstDefault : undefined} className="chat-menu-item" onSelect={() => setting.save(o.value)} data-testid="chat-menu-default-item">
                  <span className="chat-menu-check">{setting.value === o.value && <Check size={14} aria-hidden="true" />}</span>
                  <span className="chat-menu-label">{o.label}</span>
                </DropdownMenu.Item>
              ))}
            </>
          ) : (
            <>
              {options.map((o) => (
                <DropdownMenu.Item key={o.value ?? "default"} className="chat-menu-item" disabled={o.value === null && defaultBlocked} onSelect={() => onSelect(o.value)} data-testid="chat-menu-model-item">
                  <span className="chat-menu-check">{modelChecked(model, o, options) && <Check size={14} aria-hidden="true" />}</span>
                  <span>
                    <span className="chat-menu-label" data-testid="chat-menu-model-name">{modelOptionLabel(o, meta?.models)}</span>
                    {o.value === null && standsFor !== "Default" && <span className="chat-menu-hint" data-testid="chat-menu-default-model">{standsFor}</span>}
                    {o.value === null && defaultBlocked && <span className="chat-menu-hint">Only before Claude has started</span>}
                  </span>
                </DropdownMenu.Item>
              ))}
              {setting && options.some((o) => o.value === null) && (
                <DropdownMenu.Item className="chat-menu-item" onSelect={(e) => { e.preventDefault(); setChoosingDefault(true); }} data-testid="chat-menu-default-change">
                  <span className="chat-menu-check" aria-hidden="true" />
                  <span className="chat-menu-label">Change default...</span>
                </DropdownMenu.Item>
              )}
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
