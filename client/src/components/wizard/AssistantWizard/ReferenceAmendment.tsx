import { MenuSelect } from "../../common/MenuSelect";
import { useState } from "react";
import { creatorDocuments, referenceChange, type AmendmentMode } from "../../../lib/skillCreatorApi";

type Review = Awaited<ReturnType<typeof referenceChange>> & { mode: AmendmentMode };

export function ReferenceAmendment({ revision, canAppend, busy, setWriting, draftId }: {
  revision: number; draftId?:string; canAppend: boolean; busy: boolean; setWriting: (value: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  const [names, setNames] = useState<string[]>();
  const [path, setPath] = useState("");
  async function load(target?:string) {
    if (busy || pending) return;
    setPending(true);
    setWriting(true);
    setReview(undefined);
    setError(false);
    try {
      const result = await creatorDocuments(target,draftId);
      setNames(result.documents);
      setName(result.added ?? "");
      setPath("");
    } catch { setError(true); }
    finally { setPending(false); setWriting(false); }
  }
  async function run(mode: AmendmentMode, approval?: string) {
    if (busy || pending) return;
    setPending(true);
    setWriting(true);
    setError(false);
    try {
      const result = await referenceChange(revision, name, mode, approval,draftId);
      setReview({ ...result, mode });
    } catch {
      setError(true);
      setReview(undefined);
    } finally {
      setPending(false);
      setWriting(false);
    }
  }
  const disabled = busy || !/^[a-z][a-z0-9-]{0,47}$/.test(name);
  return <details onToggle={e => { if (e.currentTarget.open && !names) void load(); }}>
    <summary>{canAppend ? "Update an external reference" : "Manage external references"}</summary>
    <div className="grid min-w-0 gap-3 py-2">
      {names && (names.length ? <label className="grid gap-1">Document
        <MenuSelect aria-label="Document" className="org-control w-full" value={name} disabled={busy || pending}
          onChange={nextValue => { setName(nextValue); setError(false); setReview(undefined); }}>
          <option value="">Choose a document</option>
          {names.map(v => <option key={v} value={v}>{v}</option>)}
        </MenuSelect>
      </label> : <p>No external documents are authorized yet.</p>)}
      {names && <details>
        <summary>Authorize one document</summary>
        <label className="grid gap-1">Full path to an existing Markdown file
          <input className="org-control w-full" disabled={busy || pending} value={path} maxLength={1024}
            onChange={e => { setPath(e.target.value); setReview(undefined); }} />
        </label>
        <p>Allow this organization to preview and update only this document. It stays local. Each change requires separate approval.</p>
        <button className="btn-outline" type="button" disabled={busy || pending || !path.trim()}
          onClick={() => void load(path.trim())}>Authorize this file</button>
      </details>}
      {name && canAppend && <button className="btn-outline" type="button" disabled={disabled} onClick={() => void run("append")}>Preview research notes</button>}
      {name && <button className="btn-outline" type="button" disabled={disabled} onClick={() => void run("restore")}>Check for a backup</button>}
      {pending && <p role="status">Checking the reference…</p>}
      {error && <p role="alert">Could not verify the document or a matching backup. Check the file and its permissions.</p>}
      {review && <strong>{review.target}</strong>}
      {review?.written ? <p role="status">Reference updated. A private backup is beside the document.</p> : review && <>
        <details><summary>Current contents</summary><pre>{review.before}</pre></details>
        {review.mode === "append" ? <><h3>Added at the end</h3><pre>{review.after.slice(review.before.length)}</pre></> :
          <><h3>Restored contents</h3><pre>{review.after}</pre></>}
        <p>Approval saves a backup beside the document and changes this file only. If it has changed, preview again.</p>
        <button className="btn-primary" type="button" disabled={busy} onClick={() => void run(review.mode, review.token)}>
          {review.mode === "append" ? "Approve and append" : "Approve and restore"}
        </button>
        <button className="btn-outline" type="button" disabled={busy} onClick={() => setReview(undefined)}>Cancel</button>
      </>}
    </div>
  </details>;
}
