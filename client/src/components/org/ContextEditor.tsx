import "../../pages/assistant-chat.css";
import { useState, type ChangeEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { EditDialogFrame, SaveButtons } from "./assistant/AssistantEditDialog";
import { RawMarkdownField } from "../external/SmartViewer/RawMarkdownField";
import { ApiError } from "../../lib/externalApi";
import { assistantChatId, saveAssistantChatContext, type AssistantChatContext, type ContextDocument } from "../../lib/assistantChatApi";

type Assistant = { id: string; name: string };
const bytes = (text: string) => new TextEncoder().encode(text).length;
function validDocumentName(name: string): boolean {
  const basename = name.slice(0,-3);
  return /^[\p{L}\p{N}_ -]{1,100}\.md$/iu.test(name) && basename.trim() === basename && name === name.normalize("NFC") &&
    !/^(context|con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/iu.test(basename);
}

export function validContextDocuments(documents: ContextDocument[]): boolean {
  const names = new Set(documents.map(document => document.name.toLowerCase()));
  return documents.length <= 12 && names.size === documents.length && !names.has("context.md") &&
    documents.every(document => validDocumentName(document.name) && bytes(document.text) <= 16000 && !document.text.includes("\0")) &&
    documents.reduce((sum, document) => sum + bytes(document.text), 0) <= 48000;
}

function ContextDocuments({ documents, disabled, onChange, onImporting }: {documents:ContextDocument[];disabled:boolean;onChange:(documents:ContextDocument[])=>void;onImporting:(value:boolean)=>void}) {
  const [selected,setSelected] = useState<number>();
  const [issue,setIssue] = useState<string>();
  const add = (document: ContextDocument) => {
    onChange([...documents,document]); setSelected(documents.length); setIssue(undefined);
  };
  const importDocument = async (event:ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 16000 || !validDocumentName(file.name) || documents.some(doc=>doc.name.toLowerCase()===file.name.toLowerCase())) {
      setIssue("Choose a Markdown file with a new name, up to 16 KB."); return;
    }
    onImporting(true);
    try {
      const text = new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      if (!validContextDocuments([...documents,{name:file.name,text}])) {setIssue("The context document limit has been reached."); return;}
      add({name:file.name,text});
    } catch {setIssue("This Markdown file could not be read as UTF-8 text.");}
    finally {onImporting(false);}
  };
  const update=(index:number,change:Partial<ContextDocument>)=>onChange(documents.map((doc,i)=>i===index?{...doc,...change}:doc));
  return <section className="grid gap-3" aria-label="Context documents">
    <h3 className="font-semibold">Documents</h3>
    <p className="org-meta">Add background documents for the selected assistants. Up to 12 Markdown files, 16 KB each and 48 KB total.</p>
    {documents.map((doc,index)=><div key={index} className="grid gap-3">
      <div className="org-actions"><button type="button" className="btn-outline" aria-expanded={selected===index} onClick={()=>setSelected(selected===index?undefined:index)}>{doc.name || "Untitled document"}</button>
        <button type="button" className="btn-outline" disabled={disabled} aria-label={`Remove ${doc.name || "document"}`} onClick={()=>{onChange(documents.filter((_,i)=>i!==index));setSelected(undefined);}}>Remove</button></div>
      {selected===index && <><label className="grid gap-2 font-medium">File name<input className="org-control w-full" value={doc.name} disabled={disabled} onChange={event=>update(index,{name:event.target.value})}/></label>
        <RawMarkdownField label={`Contents of ${doc.name || "document"}`} rows={8} value={doc.text} readOnly={disabled} onChange={value=>update(index,{text:value})}/></>}
    </div>)}
    <div className="org-actions"><button type="button" className="btn-outline" disabled={disabled||documents.length>=12} onClick={()=>add({name:"",text:""})}>Add document</button>
      <label className="btn-outline btn-row-level cursor-pointer focus-within:outline-2 focus-within:outline-offset-2">Import Markdown<input className="sr-only" type="file" accept=".md,text/markdown" disabled={disabled||documents.length>=12} onChange={event=>void importDocument(event)}/></label></div>
    {issue&&<p role="alert">{issue}</p>}
    {!validContextDocuments(documents)&&<p role="alert">Use distinct Markdown file names and keep within the document limits.</p>}
  </section>;
}

export function ContextEditor({context,assistants,documentsSupported=false,onClose,onSaved}: {context?:AssistantChatContext;assistants:Assistant[];documentsSupported?:boolean;onClose:()=>void;onSaved:(context:AssistantChatContext)=>void}) {
  const [draft,setDraft] = useState<AssistantChatContext>(()=>context ?? {contextId:assistantChatId(),revision:0,name:"",brief:"",assistantIds:[],references:[]});
  const [references,setReferences] = useState(draft.references.join("\n"));
  const [documents,setDocuments] = useState(draft.documents??[]);
  const [importing,setImporting] = useState(false);
  const save = useMutation({
    mutationFn:()=>saveAssistantChatContext({...draft,name:draft.name.trim(),references:references.split(/\r?\n/).map(value=>value.trim()).filter(Boolean),...(documentsSupported?{documents}:{})}),
    onSuccess:result=>onSaved(result.context),
  });
  const canSave = !importing && !!draft.name.trim() && (documentsSupported||draft.assistantIds.length>0) && (!documentsSupported||validContextDocuments(documents));
  return <EditDialogFrame fit fullSheet title={context?"Edit context":"New context"} testId="assistant-chat-context"
      onClose={()=>{if(!save.isPending)onClose();}}
      footer={<SaveButtons onCancel={()=>{if(!save.isPending)onClose();}} onSave={()=>save.mutate()} pending={save.isPending} disabled={!canSave} label="Save context"/>}>
      <div className="grid gap-4">
      <p className="org-meta">Share product or work background with selected assistants.</p>
      <label className="grid gap-2 font-medium">Name<input className="org-control w-full" required value={draft.name} disabled={save.isPending} maxLength={120} onChange={event=>setDraft({...draft,name:event.target.value})}/></label>
      <label className="grid gap-2 font-medium">Background<textarea className="org-control w-full" rows={4} value={draft.brief} disabled={save.isPending} maxLength={6000} placeholder="Purpose, audience, typical use…" onChange={event=>setDraft({...draft,brief:event.target.value})}/></label>
      {documentsSupported&&<ContextDocuments documents={documents} disabled={save.isPending||importing} onChange={setDocuments} onImporting={setImporting}/>}
      <fieldset className="grid gap-2" disabled={save.isPending}><legend className="font-semibold">Assistants with this context</legend>{assistants.map(assistant=><label className="flex min-h-11 items-center gap-3" key={assistant.id}><input type="checkbox" className="size-5 shrink-0" checked={draft.assistantIds.includes(assistant.id)} onChange={event=>setDraft({...draft,assistantIds:event.target.checked?[...draft.assistantIds,assistant.id]:draft.assistantIds.filter(id=>id!==assistant.id)})}/>{assistant.name}</label>)}</fieldset>
      <label className="grid gap-2 font-medium">Reference files (optional)<textarea className="org-control w-full" rows={3} value={references} disabled={save.isPending} placeholder="product-brief.md" onChange={event=>setReferences(event.target.value)}/><small className="org-meta">One relative Markdown or text path per line. Existing assistant permissions apply.</small></label>
      {save.isError&&<p role="alert">{save.error instanceof ApiError&&save.error.status===412?"This context changed elsewhere. Your draft is still here. Check the latest version before saving.":"Could not save this context. Check the selected assistants, documents and references, or try again."}</p>}
      </div>
  </EditDialogFrame>;
}
