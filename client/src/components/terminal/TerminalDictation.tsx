import { useState } from "react";
import { DictationControl } from "../common/DictationControl";

/** A terminal has no safe unsent composer. Keep the transcript editable and copy-only. */
export function TerminalDictation({ active }: { active: boolean }) {
  const [text, setText] = useState("");
  const [preview, setPreview] = useState(false);
  const [message, setMessage] = useState("");
  return <div className="terminal-dictation">
    <DictationControl active={active} onText={spoken => { setPreview(true); setText(previous => [previous, spoken].filter(Boolean).join(" ")); }} />
    {active && preview && <div className="settings-surface flex flex-col gap-2">
      <label>Dictated message<textarea rows={3} className="w-full" value={text} onChange={event => setText(event.target.value)} /></label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={!text} onClick={() => { if (!navigator.clipboard?.writeText) { setMessage("Select the text to copy it manually."); return; } void navigator.clipboard.writeText(text).then(() => setMessage("Copied. Paste when ready."), () => setMessage("Could not copy. Select the text to copy it manually.")); }}>Copy</button>
        <button type="button" className="btn-outline" onClick={() => { setText(""); setMessage(""); setPreview(false); }}>Close</button>
      </div>
      {message && <p role="status">{message}</p>}
    </div>}
  </div>;
}
