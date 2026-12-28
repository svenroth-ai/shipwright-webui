import { useEffect, useSyncExternalStore } from "react";

export interface DictationSettings {
  enabled: boolean;
  provider: "local" | "openai";
  model: "tiny" | "base" | "small" | "medium" | "large-v3" | "turbo";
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
}
const endpoint = "/api/settings/dictation";
let current: DictationView | null = null;
let pending: Promise<DictationView> | undefined;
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
export function useDictationAvailability(active: boolean): DictationView | null {
  const view = useSyncExternalStore(subscribe, () => current, () => null);
  useEffect(() => {
    if (!active || !canRecordDictation()) return;
    const refresh = () => { void refreshDictation().catch(() => undefined); };
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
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
