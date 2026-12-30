import { useEffect, useSyncExternalStore } from "react";

export const WHISPER_MODELS = ["tiny", "base", "small", "medium", "large-v3", "turbo"] as const;
export const COMPARISON_MODELS = ["turbo", "parakeet-tdt-0.6b-v3", "qwen3-asr-1.7b"] as const;
export type ComparisonModel = typeof COMPARISON_MODELS[number];
export type LocalDictationModel = typeof WHISPER_MODELS[number] | ComparisonModel;
export const dictationModelLabel = (model: LocalDictationModel): string => {
  switch (model) {
    case "turbo": return "Whisper Turbo";
    case "parakeet-tdt-0.6b-v3": return "NVIDIA Parakeet TDT 0.6B V3";
    case "qwen3-asr-1.7b": return "Qwen3-ASR 1.7B";
    default: return "Whisper " + model;
  }
};
export interface LocalModelReadiness {
  model: LocalDictationModel;
  installed: boolean;
  issue: string | null;
}
export interface ComparisonResult {
  model: ComparisonModel;
  text: string;
  elapsedMs: number;
  warm: boolean;
}

export interface DictationSettings {
  enabled: boolean;
  provider: "local" | "openai";
  model: LocalDictationModel;
  inputLanguage: "de" | "en";
  outputLanguage: "de" | "de-CH" | "en";
  mode: "verbatim" | "clean" | "professional" | "custom";
  instructions: string;
  terms: string[];
  corrections: { from: string; to: string }[];
}
export interface DictationView {
  settings: DictationSettings;
  ready: boolean;
  issue: string | null;
  revision: string;
  localModels?: LocalModelReadiness[];
}
const endpoint = "/api/settings/dictation";
let current: DictationView | null = null;
let pending: Promise<DictationView> | undefined;
let lastIntentCheck = Number.NEGATIVE_INFINITY;
let lastInputAt = Number.NEGATIVE_INFINITY;
const listeners = new Set<() => void>();
function publish(view: DictationView | null) {
  current = view;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
async function readResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.data) throw new Error(typeof body?.error === "string" ? body.error : "Dictation is unavailable. Try again.");
  return body.data as T;
}
export function refreshDictation(): Promise<DictationView> {
  pending ??= fetch(endpoint, { cache: "no-store" })
    .then(readResponse<DictationView>)
    .then(view => { publish(view); return view; })
    .catch(error => { publish(null); throw error; })
    .finally(() => { pending = undefined; });
  return pending;
}
export async function saveDictation(settings: DictationSettings): Promise<DictationView> {
  await pending?.catch(() => undefined);
  const view = await readResponse<DictationView>(await fetch(endpoint, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings),
  }));
  publish(view);
  return view;
}
export const canRecordDictation = () => typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;
let activeViews = 0;
let removeAvailabilityEvents: (() => void) | undefined;

function subscribeAvailability() {
  const refresh = () => { if (canRecordDictation()) void refreshDictation().catch(() => undefined); };
  if (++activeViews === 1) {
    const visible = () => { if (document.visibilityState === "visible") refresh(); };
    let intentTimer: ReturnType<typeof setTimeout> | undefined;
    const checkIntent = () => {
      if ((current?.settings.enabled && current.ready) || !canRecordDictation()) return;
      const remaining = 2000 - (Date.now() - lastIntentCheck);
      if (remaining > 0) {
        intentTimer ??= setTimeout(() => { intentTimer = undefined; checkIntent(); }, remaining);
        return;
      }
      lastIntentCheck = Date.now();
      refresh();
    };
    const intent = (event: Event) => {
      // A different device may enable dictation while this chat remains open.
      // Only an unavailable control needs an on-interaction readiness check.
      if (current?.settings.enabled && current.ready) return;
      if (!(event.target instanceof Element) || !event.target.closest(".chat-composer, .task-dictation-field")) return;
      if (event.type === "input") {
        const now = Date.now();
        const newBurst = now - lastInputAt >= 2000;
        lastInputAt = now;
        if (!newBurst) return;
      }
      checkIntent();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", visible);
    const intentEvents = ["pointerover", "pointerdown", "focusin", "input"];
    for (const type of intentEvents) document.addEventListener(type, intent);
    removeAvailabilityEvents = () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", visible);
      for (const type of intentEvents) document.removeEventListener(type, intent);
      clearTimeout(intentTimer);
    };
  }
  refresh();
  return () => {
    if (--activeViews === 0) {
      removeAvailabilityEvents?.();
      removeAvailabilityEvents = undefined;
    }
  };
}

export function useDictationAvailability(active: boolean): DictationView | null {
  const view = useSyncExternalStore(subscribe, () => current, () => null);
  useEffect(() => {
    if (active) return subscribeAvailability();
  }, [active]);
  return view;
}
export async function transcribeDictation(clip: Blob, revision: string, signal: AbortSignal): Promise<string> {
  const response = await fetch("/api/dictation", {
    method: "POST", body: clip, signal,
    headers: { "Content-Type": clip.type, "X-Dictation-Revision": revision },
  });
  if (response.status === 409) void refreshDictation().catch(() => undefined);
  return (await readResponse<{ text: string }>(response)).text;
}

export class DictationComparisonError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function compareDictation(clip: Blob, revision: string, model: ComparisonModel, signal: AbortSignal): Promise<ComparisonResult> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal.aborted) cancel();
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, 200_000);
  try {
    const response = await fetch("/api/dictation/compare", {
      method: "POST", body: clip, signal: controller.signal,
      headers: { "Content-Type": clip.type, "X-Dictation-Revision": revision, "X-Dictation-Model": model },
    });
    if (response.status === 409) void refreshDictation().catch(() => undefined);
    let result: ComparisonResult;
    try { result = await readResponse<ComparisonResult>(response); }
    catch (error) {
      throw new DictationComparisonError(error instanceof Error ? error.message : "Comparison failed.", response.status);
    }
    if (result.model !== model || typeof result.text !== "string" || !Number.isFinite(result.elapsedMs) || result.elapsedMs < 0 || typeof result.warm !== "boolean")
      throw new Error("The model returned an invalid comparison result.");
    return result;
  } catch (error) {
    if (controller.signal.aborted && !signal.aborted) throw new Error("The model took too long. Try a shorter recording.");
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}
