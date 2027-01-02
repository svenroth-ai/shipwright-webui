import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { CircleCheck } from "lucide-react";
import { ProfileRowContent } from "./assistantBits";
import { assistantKeys, fetchAssistantPage, type AssistantPageView } from "../../../lib/assistantApi";
import { editErrorText } from "../../../lib/assistantEditApi";
import { suggestionLabels, suggestionLinks, type SetupSuggestion, type SetupSuggestionTarget } from "../../../lib/setupSuggestions";
import { useSaveSettings } from "./AssistantEditDialog";

export type CurrentSetting = { description: string; configured: boolean };

export function SavedSetupReminders({ view, currentSettings }: {
  view: AssistantPageView;
  currentSettings: Partial<Record<SetupSuggestionTarget, CurrentSetting>>;
}) {
  const { state } = useLocation();
  const save = useSaveSettings(view.id);
  const suggestions = view.setupSuggestions ?? [];
  if (!suggestions.length) return null;
  const rows = suggestions.map((item, index) => ({ item, index, current: currentSettings[item.target] }));
  const open = rows.filter(row => !row.current?.configured);
  const configured = rows.filter(row => row.current?.configured);
  const renderRows = (values: typeof rows) => (
    <ul className="grid divide-y divide-[var(--color-border)] m-0 p-0 list-none">
      {values.map(({ item, index, current }) => (
        <li className="grid gap-2 py-2" key={`${item.target}-${index}`}>
          <p className="m-0 break-words">{item.text}</p>
          <p className="org-meta m-0">{current ? `Current: ${current.description}` : "Open the setting to check its current configuration."}</p>
          <div className="flex flex-wrap gap-2">
            <Link to={suggestionLinks[item.target]} state={state} className="btn-outline">{suggestionLabels[item.target]}</Link>
            <button type="button" className="btn-outline" disabled={save.isPending} onClick={() => save.mutate({group:"setup-suggestions",rev:view.rev,change:{setupSuggestions:suggestions.filter((_, i) => i !== index)}})}>Dismiss reminder</button>
          </div>
        </li>
      ))}
    </ul>
  );
  return <section id="assistant-setup-guidance" tabIndex={-1} className="grid gap-2 py-2" aria-label="Setup reminders">
    <h3 className="text-base font-semibold">Optional setup notes</h3>
    <p className="org-meta">Saved suggestions to consider or dismiss. They do not change current settings.</p>
    {open.length > 0 && renderRows(open)}
    {configured.length > 0 && <details className="assistant-configured-reminders">
      <summary className="assistant-summary-row">
        <ProfileRowContent icon={CircleCheck} title={`Notes for configured settings (${configured.length})`} description="Optional to revisit or dismiss." />
      </summary>
      {renderRows(configured)}
    </details>}
    {save.isError && <p role="alert">{editErrorText(save.error)}</p>}
  </section>;
}

/** The draft's own recommendations are inert until the operator explicitly saves a list for this assistant. */
export function CreatorSetupReminders({assistantId,suggestions,busy}:{assistantId:string;suggestions:SetupSuggestion[];busy:boolean}) {
  const page=useQuery({queryKey:assistantKeys.page(assistantId),queryFn:()=>fetchAssistantPage(assistantId),retry:false});
  const save=useSaveSettings(assistantId);
  const existing=page.data?.setupSuggestions??[];
  const key=(item:SetupSuggestion)=>JSON.stringify([item.target,item.text]);
  const savedKeys=new Set(existing.map(key));
  const additions=suggestions.filter((item,index)=>!savedKeys.has(key(item))&&suggestions.findIndex(other=>key(other)===key(item))===index);
  const total=existing.length+additions.length;
  return <section className="creator-section-stack" aria-label="Suggested setup reminders"><h3>Suggested setup reminders</h3><p>Keep these on the assistant’s readiness page for later. Saving them does not change access, stage or settings.</p>
    <ul>{suggestions.map((item,index)=><li key={`${item.target}-${index}`}><strong>{suggestionLabels[item.target]}</strong> {item.text}</li>)}</ul>
    {page.isError?<p role="alert">The assistant’s current reminders could not be loaded. <button type="button" className="btn-outline" onClick={()=>void page.refetch()}>Try again</button></p>:total>12?<p role="status">Dismiss finished reminders on the assistant’s page before adding more (12 maximum).</p>:page.data&& !additions.length?<p role="status">These reminders are already saved.</p>:<button type="button" className="btn-outline" disabled={busy||page.isPending||!page.data||save.isPending||!additions.length} onClick={()=>{if(page.data)save.mutate({group:"setup-suggestions",rev:page.data.rev,change:{setupSuggestions:[...existing,...additions]}});}}>Save setup reminders</button>}
    {save.isError&&<p role="alert">{editErrorText(save.error)}</p>}{save.isSuccess&&<p role="status">Setup reminders saved.</p>}
  </section>;
}
