import { open } from "node:fs/promises";
import path from "node:path";
import { claudeProfileRoot } from "../core/claude-profile.js";
import type { GlobalSettings } from "../types/settings.js";
import { knownModels, survivesSpawn } from "./chat-known-models.js";
import { isChatMode, type ChatMode } from "./chat-types.js";

export interface ChatDefaults { mode: ChatMode; model?: string; unavailable?: boolean; fallback?: string }

// Read only the active host profile, never a project file or a browser-supplied path.
async function profileChoices(env: NodeJS.ProcessEnv) {
  try {
    const file = await open(path.join(claudeProfileRoot(env), "settings.json"), "r");
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > 1024 * 1024) return {};
      const raw = JSON.parse(await file.readFile("utf8"));
      return { model: raw?.model, mode: raw?.permissions?.defaultMode };
    } finally { await file.close(); }
  } catch { return {}; }
}

export async function chatDefaults(settings: Partial<GlobalSettings>, env: NodeJS.ProcessEnv): Promise<ChatDefaults> {
  const profile = await profileChoices(env);
  const mode = settings.chatDefaultMode ?? profile.mode;
  const chosen = settings.defaultModel || env.ANTHROPIC_MODEL || profile.model;
  const usable = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._\[\]-]{0,79}$/.test(v) &&
    (knownModels().length ? survivesSpawn(v) : /^(?:sonnet|opus|haiku|claude-(?:sonnet|opus|haiku)-\d{1,2}-\d{1,2})$/.test(v));
  const valid = usable(chosen);
  const fallback = env.ANTHROPIC_MODEL || profile.model;
  return { mode: isChatMode(mode) ? mode : "default", ...(valid ? { model: chosen } : {}), ...(usable(fallback) ? { fallback } : {}),
    ...(chosen && !valid || mode && !isChatMode(mode) ? {unavailable:true} : {}) };
}

export function assistantDefaults(policy: {models:string[]; modes:string[];defaultModel:string;defaultMode:string;assistantModelsVersion?:1}, prefs: ChatDefaults) {
  const resolved = knownModels().find(m=>m.value===prefs.model)?.model ?? prefs.model;
  const model = policy.assistantModelsVersion === 1 ? policy.defaultModel : policy.models.find(id=>id===resolved || id.startsWith("claude-"+resolved+"-"));
  const mode = policy.modes.includes(prefs.mode) ? prefs.mode : undefined;
  return {...policy,defaultModel:model ?? policy.defaultModel,defaultMode:mode ?? policy.defaultMode,
    ...(prefs.unavailable || prefs.model && !model || !mode ? {adjusted:true} : {})};
}
