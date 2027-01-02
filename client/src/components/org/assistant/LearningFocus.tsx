import { ChatLoadingDots } from "../../common/ChatLoading";
import { useState } from "react";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { editErrorText, isConflict, refineFocus } from "../../../lib/assistantEditApi";
import { EditDialogFrame, SaveButtons, useSaveSettings } from "./AssistantEditDialog";
import { ProfileRowContent } from "./assistantBits";
import { beginFocusAdvice, FocusAdvice } from "./FocusAdvice";
import { StructuredFocusEditor } from "./StructuredFocusEditor";
import { ScanEye } from "lucide-react";

export function LearningFocus({ view }: { view: AssistantPageView }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="assistant-focus">
      <button type="button" className="assistant-summary-row" aria-label="Edit learning focus" data-testid="edit-focus" onClick={() => setOpen(true)}><ProfileRowContent icon={ScanEye} title="Learning focus" description={view.learningFocus?.objective || view.watcherFocus || "No priority set"} /></button>
      {open && <FocusEditor view={view} close={() => setOpen(false)} />}
    </div>
  );
}

function FocusEditor({ view, close }: { view: AssistantPageView; close: () => void }) {
  const [detailed,setDetailed] = useState(!!view.learningFocus);
  const [initial,setInitial] = useState(view.watcherFocus ?? "");
  if (detailed) return <StructuredFocusEditor view={view} initial={initial} close={close} onSimple={view.learningFocus?undefined:()=>setDetailed(false)}/>;
  return <SimpleFocusEditor view={view} initial={initial} close={close} onDetailed={text=>{setInitial(text);setDetailed(true);}}/>;
}

function SimpleFocusEditor({ view, initial, close, onDetailed }: { view: AssistantPageView; initial:string; close: () => void; onDetailed:(text:string)=>void }) {
  const [base] = useState(view);
  const original = base.watcherFocus ?? "";
  const [text, setText] = useState(initial);
  const [turns, setTurns] = useState<{ question: string; answer: string }[]>([]);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [cost, setCost] = useState(0);
  const [advice, setAdvice] = useState<string | null>(null);
  const [guided, setGuided] = useState(false);
  const save = useSaveSettings(base.id);
  const conflict = base.rev !== view.rev || (save.isError && isConflict(save.error));
  const value = draft ?? text;
  const invalid = value.length > 500 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
  const locked = busy || save.isPending || conflict;
  const cancel = () => { if (!save.isPending) close(); };
  const accept = () => save.mutate({ group: "focus", rev: base.rev, change: { watcherFocus: value.trim() } }, { onSuccess: close });

  async function ask() {
    setBusy(true);
    setFailed(false);
    const next = question ? [...turns, { question, answer: answer.trim() }] : turns;
    try {
      const result = await refineFocus(base.id, text, next);
      setCost(sum => sum + result.costUsd);
      setTurns(next);
      setQuestion(result.question);
      setAnswer("");
      if (result.draft) setDraft(result.draft);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  if (advice && !conflict) return <EditDialogFrame fit fullSheet title="Refine learning focus" testId="focus-advice-dialog" onClose={cancel}
    footer={<button type="button" className="btn-outline" onClick={()=>setAdvice(null)}>Back to focus</button>}>
    <FocusAdvice view={base} conversationId={advice}
      onUse={reply=>{setDraft(reply);setAdvice(null);}} onGuided={()=>{setGuided(true);setAdvice(null);}}/>
  </EditDialogFrame>;

  return (
    <EditDialogFrame fit fullSheet title="Learning focus" testId="learning-focus-dialog" onClose={cancel}
      footer={<SaveButtons onCancel={cancel} pending={save.isPending} onSave={accept}
        disabled={locked || invalid || value.trim() === original} label={draft === null ? "Save focus" : "Accept and save"} />}>
      <p>What patterns should this assistant learn from? This priority leaves its job and permissions unchanged.</p>
      <button type="button" className="btn-outline btn-row-level self-start" disabled={locked} onClick={()=>onDetailed(value)}>Define a detailed focus</button>
      <div className="[overflow-wrap:anywhere]"><strong>Saved focus</strong><p>{original || "No priority set"}</p></div>
      {draft !== null && text !== original && <p className="[overflow-wrap:anywhere]">Your version: {text}</p>}
      <label htmlFor="focus-line">{draft === null ? "New focus" : "Suggested focus (editable)"}</label>
      <textarea id="focus-line" className="org-control w-full learning-words" rows={6} maxLength={500} disabled={locked}
        placeholder="Notice how I shorten release notes for customers."
        value={value} onChange={e => {
          if (draft !== null) setDraft(e.target.value);
          else { setText(e.target.value); setTurns([]); setQuestion(""); setAnswer(""); }
        }} />
      <p className="aw-muted">{invalid ? "Use a single line of up to 500 characters without control characters." : "Up to 500 characters. Leave blank to clear."}</p>
      {draft === null ? (
        <>
          <button type="button" className="btn-outline btn-row-level self-start" disabled={locked || invalid}
            onClick={()=>setAdvice(beginFocusAdvice(base,text))}>Help me refine</button>
          {!guided && <button type="button" className="btn-outline btn-row-level self-start" disabled={locked || invalid}
            onClick={()=>setGuided(true)}>Use guided questions</button>}
          {guided && <>
          <p className="aw-muted">Claude uses your focus and up to three answers. Each request uses your Claude account, outside the assistant budget. Estimated cap of $0.50 per request.</p>
          {turns.map((turn, i) => <p className="[overflow-wrap:anywhere]" key={i}>{turn.question} {turn.answer}</p>)}
          {question && <>
            <label htmlFor="focus-answer" className="[overflow-wrap:anywhere]">{question}</label>
            <textarea id="focus-answer" className="org-control learning-note" rows={4} maxLength={500} disabled={locked} value={answer} onChange={e => setAnswer(e.target.value.replace(/[\r\n]+/g, " "))} />
          </>}
          <button type="button" className="btn-outline btn-row-level self-start" onClick={ask}
            disabled={locked || invalid || (!!question && !answer.trim())}>
            {busy ? "Asking Claude…" : question ? "Send answer" : "Ask Claude"}
          </button>
          </>}
        </>
      ) : <button type="button" className="btn-outline btn-row-level self-start" disabled={locked}
        onClick={() => { setDraft(null); setTurns([]); }}>Use my version</button>}
      <p role="status">{busy ? <><ChatLoadingDots /> Waiting for Claude…</> : cost > 0 ? `Claude requests so far: $${cost.toFixed(3)}` : ""}</p>
      {failed && <p role="alert">Claude could not help this time. You can still edit and save the focus yourself.</p>}
      {conflict ? <p role="alert">This assistant changed. Copy your edits and reopen the focus to review the latest version.</p>
        : save.isError && <p role="alert">{editErrorText(save.error)}</p>}
    </EditDialogFrame>
  );
}
