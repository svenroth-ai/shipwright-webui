import { useEffect, useState } from "react";
import { DictationControl } from "../common/DictationControl";
import { COMPARISON_MODELS, canRecordDictation, compareDictation, dictationModelLabel, DictationComparisonError,
  type ComparisonModel, type ComparisonResult, type DictationView } from "../../lib/dictationApi";

type ModelState = { status: "waiting" | "running" | "stopped" } | { status: "done"; result: ComparisonResult } | { status: "failed"; message: string };

export function DictationComparison({ view, active, busy, onPendingChange }: {
  view: DictationView;
  active: boolean;
  busy: boolean;
  onPendingChange: (pending: boolean) => void;
}) {
  const [results, setResults] = useState<Partial<Record<ComparisonModel, ModelState>>>({});
  const available = COMPARISON_MODELS.filter(model => view.localModels?.some(item => item.model === model && item.installed));
  const ready = view.settings.enabled && view.settings.provider === "local" && available.length >= 2 && canRecordDictation();
  useEffect(() => { setResults({}); }, [active, view.revision]);

  async function run(clip: Blob, revision: string, signal: AbortSignal) {
    setResults(Object.fromEntries(available.map(model => [model, { status: "waiting" }])));
    for (const model of available) {
      if (signal.aborted) return;
      setResults(previous => ({ ...previous, [model]: { status:"running" } }));
      try {
        const result = await compareDictation(clip, revision, model, signal);
        if (signal.aborted) return;
        setResults(previous => ({ ...previous, [model]: { status:"done", result } }));
      } catch (error) {
        if (signal.aborted) return;
        const message = error instanceof Error ? error.message : "Could not compare this model.";
        setResults(previous => ({ ...previous, [model]: { status:"failed", message } }));
        if (error instanceof DictationComparisonError && [401,403,409,429].includes(error.status)) {
          setResults(previous=>Object.fromEntries(Object.entries(previous).map(([key,value])=>[key,value.status==="waiting" ? {status:"stopped"} : value])));
          if (error.status === 429) throw new Error("Dictation is busy. Retry this recording when the host is free.");
          throw new Error(error.status === 409
            ? "Comparison paused. Discard this recording and check your saved dictation settings before trying again."
            : "Comparison stopped. Access to local dictation was refused. Discard this recording before trying again.");
        }
      }
    }
  }

  function pendingChanged(pending: boolean) {
    onPendingChange(pending);
    if (!pending) setResults(previous=>Object.fromEntries(Object.entries(previous).map(([key,value])=>
      [key,value.status==="running" || value.status==="waiting" ? {status:"stopped"} : value])));
  }

  function reason() {
    if (!view.settings.enabled || view.settings.provider !== "local") return "Enable and save local dictation to compare models.";
    if (available.length < 2) return "Install at least two local models to compare them.";
    if (!canRecordDictation()) return "Microphone recording is unavailable in this browser.";
    return null;
  }

  return <section className="settings-surface settings-surface--plain dictation-comparison" id="dictation-model-comparison" tabIndex={-1} aria-label="Compare local models">
    <h3 className="m-0 text-sm font-semibold">Compare local models</h3>
    <p className="text-sm">Record once and compare the installed models on the host. Whisper and Qwen use {view.settings.inputLanguage === "de" ? "German" : "English"} and dictionary hints. Parakeet detects the language automatically. All results use saved spelling and corrections without translation or editing.</p>
    <p className="text-sm">Times include model loading when needed.</p>
    {reason() && <p className="text-sm" role="status">{reason()}</p>}
    <DictationControl active={active && !busy} comparison={{ready,revision:view.revision,run}} label="comparison sample"
      onStart={()=>setResults({})} onPendingChange={pendingChanged} />
    <div className="dictation-comparison-results" aria-live="polite" aria-atomic="false">
      {COMPARISON_MODELS.map(model=>{
        const installation=view.localModels?.find(item=>item.model===model);
        const state=results[model];
        return <article key={model} className="dictation-comparison-result" aria-label={dictationModelLabel(model)}>
          <div className="dictation-result-head">
            <strong>{dictationModelLabel(model)}</strong>
            <span className="text-sm">{state?.status === "running" ? "Transcribing…" :
              state?.status === "waiting" ? "Waiting" : state?.status === "done" ? `${(state.result.elapsedMs / 1000).toFixed(1)} s` :
              state?.status === "failed" ? "Failed" : state?.status === "stopped" ? "Not compared" : installation?.installed ? "Installed" : "Unavailable"}</span>
          </div>
          {state?.status === "done" && <>
            <p className="dictation-result-transcript">{state.result.text || "No speech recognised."}</p>
            <p className="text-sm">{state.result.warm ? "Already loaded" : "Model loaded for this run"}</p>
          </>}
          {state?.status === "failed" && <p role="alert" className="text-sm">{state.message}</p>}
          {!installation?.installed && !state && <p className="text-sm">{installation?.issue ?? "Model is not installed on the host."}</p>}
        </article>;
      })}
    </div>
  </section>;
}
