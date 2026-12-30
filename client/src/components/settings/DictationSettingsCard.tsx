import { useEffect, useState } from "react";
import { canRecordDictation, refreshDictation, saveDictation, WHISPER_MODELS, COMPARISON_MODELS, dictationModelLabel, type DictationSettings, type DictationView } from "../../lib/dictationApi";
import { DictationComparison } from "./DictationComparison";
import { settingsCardStyle } from "./settingsCardStyle";

export function DictationSettingsCard({ active }: { active: boolean }) {
  const [view, setView] = useState<DictationView>();
  const [form, setForm] = useState<DictationSettings>();
  const [busy, setBusy] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [message, setMessage] = useState("");
  const [terms, setTerms] = useState("");

  const accept = (data: DictationView) => {
    setView(data);
    setForm(data.settings);
    setTerms(data.settings.terms.join("\n"));
  };
  async function load() {
    if (comparing) return;
    setBusy(true);
    setMessage("");
    try { const data = await refreshDictation(); if (form) setView(data); else accept(data); }
    catch { setMessage("Dictation settings could not be loaded. Check again."); }
    finally { setBusy(false); }
  }
  useEffect(() => { if (active && !form) void load(); }, [active]);
  const field = <K extends keyof DictationSettings>(key: K, value: DictationSettings[K]) => setForm(previous => previous ? { ...previous, [key]: value } : previous);
  async function save() {
    if (!form || comparing) return;
    const words = terms.split("\n").map(line => line.trim()).filter(Boolean);
    const rows = form.corrections.map(row => ({ from: row.from.trim(), to: row.to.trim() }));
    if (words.length > 100 || words.some(word => word.length > 100) || rows.length > 100 || rows.some(row => [row.from, row.to].some(part => !part || part.length > 100))) {
      setMessage("Use up to 100 terms and corrections, each up to 100 characters. Fill in both correction fields.");
      return;
    }
    if (form.mode === "custom" && !form.instructions.trim()) { setMessage("Enter your editing instructions."); return; }
    setBusy(true);
    setMessage("");
    try {
      accept(await saveDictation({ ...form, terms: words, corrections: rows }));
      setMessage("Saved.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save settings."); }
    finally { setBusy(false); }
  }
  const localModels = [...WHISPER_MODELS, ...(view?.localModels ? COMPARISON_MODELS.slice(1) : [])];
  const selectedInstallation = view?.localModels?.find(item=>item.model===form?.model);
  return <section className="settings-card flex flex-col gap-3" style={settingsCardStyle} data-testid="settings-dictation">
    <h2 className="m-0 text-[15px] font-semibold">Dictation</h2>
    <div className="settings-surface"><p className="settings-intro text-sm">Record a message, turn it into text and review it before sending.</p></div>
    {form && <fieldset disabled={busy || comparing} className="dictation-settings-fields flex flex-col gap-3">
      <div className="settings-surface flex flex-col gap-3">
        <label className="sw-switch-row flex items-center gap-2 font-medium"><input type="checkbox" className="sw-switch" checked={form.enabled} onChange={e => field("enabled", e.target.checked)} /> Enable dictation</label>
        <label>Transcription provider
          <select className="w-full" value={form.provider} onChange={e => field("provider", e.target.value as DictationSettings["provider"])}>
            <option value="local">Local transcription</option><option value="openai">OpenAI cloud</option>
          </select>
        </label>
        <p className="text-sm">{form.provider === "local" ? "Audio is processed on the host. Translation and advanced editing require a compatible local editor." : "Audio and dictionary terms are sent to OpenAI (gpt-transcribe). Translation and editing may also send the transcript to gpt-4.1-mini. Your configured OpenAI account may incur charges."}</p>
        {form.provider === "local" && <>
          <label>Local model
            <select className="w-full" value={form.model} onChange={e => field("model", e.target.value as DictationSettings["model"])}>
              {localModels.map(model => {
                const installed = view?.localModels?.find(item=>item.model===model);
                return <option key={model} value={model} disabled={installed?.installed===false && form.model!==model}>
                  {dictationModelLabel(model)}{installed?.installed===false ? " (unavailable)" : ""}
                </option>;
              })}
            </select>
          </label>
          {selectedInstallation?.installed===false && <p role="status" className="text-sm">{selectedInstallation.issue ?? "Install this model on the host or choose another local model."}</p>}
          {view?.localModels && <div><button type="button" className="btn-outline" onClick={()=>{
            const comparison=document.getElementById("dictation-model-comparison");
            comparison?.scrollIntoView({block:"start"});
            comparison?.focus({preventScroll:true});
          }}>Compare local models</button></div>}
        </>}
        <label>Spoken language
          <select className="w-full" value={form.inputLanguage} onChange={e => field("inputLanguage", e.target.value as DictationSettings["inputLanguage"])}><option value="de">German (Standard German)</option><option value="en">English</option></select>
        </label>
        <label>Written language
          <select className="w-full" value={form.outputLanguage} onChange={e => field("outputLanguage", e.target.value as DictationSettings["outputLanguage"])}><option value="de">German</option><option value="de-CH">German (Switzerland)</option><option value="en">English</option></select>
        </label>
        <label>Editing
          <select className="w-full" value={form.mode} onChange={e => field("mode", e.target.value as DictationSettings["mode"])}><option value="verbatim">Verbatim</option><option value="clean">Clean up</option><option value="professional">Professional</option><option value="custom">Custom instructions</option></select>
        </label>
        {form.mode === "custom" && <label>Editing instructions<textarea className="w-full" rows={4} maxLength={2000} value={form.instructions} onChange={e => field("instructions", e.target.value)} /></label>}
      </div>
      <div className="settings-surface flex flex-col gap-3">
        <h3 className="m-0 text-sm font-semibold">Dictionary</h3>
        <label>Special terms, one per line<textarea className="w-full" rows={4} value={terms} onChange={e => setTerms(e.target.value)} /></label>
        <p className="text-sm">For example, change 'ship right' to 'Shipwright'.</p>
        {form.corrections.map((row, index) => <div key={index} className="dictation-correction">
          <label>Spoken<input value={row.from} maxLength={100} onChange={e => field("corrections", form.corrections.map((item, i) => i === index ? {...item, from:e.target.value} : item))} /></label>
          <label>Write instead<input value={row.to} maxLength={100} onChange={e => field("corrections", form.corrections.map((item, i) => i === index ? {...item, to:e.target.value} : item))} /></label>
          <button type="button" className="btn-outline" aria-label={`Remove correction ${index + 1}`} onClick={() => field("corrections", form.corrections.filter((_, i) => i !== index))}>Remove</button>
        </div>)}
        <button type="button" className="btn-outline self-start" disabled={form.corrections.length >= 100} onClick={() => field("corrections", [...form.corrections, {from:"",to:""}])}>+ Add correction</button>
      </div>
      <div className="settings-surface"><div className="flex flex-col gap-3">
      {view?.settings.enabled && <p role="status">{view.ready ? (canRecordDictation() ? "Saved settings: ready to dictate." : "Saved settings: provider ready, microphone unavailable in this browser.") : view.issue ?? "Dictation is unavailable."}</p>}
      {!canRecordDictation() && <p role="status">{!window.isSecureContext ? "Microphone recording requires HTTPS or a localhost connection." : "This browser does not currently support microphone recording. Try a supported browser."}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={busy} onClick={() => { void save(); }}>Save settings</button>
        <button type="button" className="btn-outline" disabled={busy} onClick={() => { void load(); }}>Check again</button>
      </div>
      {message && <p role="status">{message}</p>}
      </div></div>
    </fieldset>}
    {view?.localModels && <DictationComparison view={view} active={active} busy={busy} onPendingChange={setComparing} />}
    {!form && <div className="settings-surface"><div className="flex flex-col gap-2">
      {busy && <p role="status">Checking dictation settings…</p>}
      {message && <p role="status">{message}</p>}
      <button type="button" className="btn-outline self-start" disabled={busy} onClick={() => { void load(); }}>Check again</button>
    </div></div>}
  </section>;
}
