import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { useOrgChart } from "../../../hooks/useOrgChart";
import { assistantChatId } from "../../../lib/assistantChatApi";
import { creatorTeamStatus, linkCreatorTeamRole, readCreatorSetup, saveCreatorSetup, skillCreatorEntry, organizationCreatorEntry, type TeamPlan, type TeamRole } from "../../../lib/skillCreatorApi";
import { MenuSelect } from "../../common/MenuSelect";

/** Translate advice-only new role keys into stable IDs, retaining links established by Leadwright. */
export function proposedTeam(suggestion:TeamPlan,previous?:TeamPlan):TeamPlan|null {
  const old=new Map(previous?.roles.map(role=>[role.roleId,role]));
  const ids=new Map(suggestion.roles.map(role=>{
    const exact=previous?.roles.find(existing=>existing.label===role.label&&existing.approach===role.approach&&existing.assistantId===role.assistantId);
    return [role.roleId,old.has(role.roleId)?role.roleId:exact?.roleId??assistantChatId()];
  }));
  if(new Set(ids.values()).size!==ids.size)return null;
  for(const role of previous?.roles??[]){
    if(!role.childDraftId)continue;
    const next=suggestion.roles.find(item=>ids.get(item.roleId)===role.roleId);
    if(!next||next.approach!==role.approach||next.assistantId!==role.assistantId)return null;
  }
  if(suggestion.roles.some(role=>role.childDraftId||role.needs.some(id=>!ids.has(id)))||suggestion.handoffs.some(item=>!ids.has(item.from)||!ids.has(item.to)))return null;
  return {...suggestion,roles:suggestion.roles.map(role=>({...role,roleId:ids.get(role.roleId)!,needs:role.needs.map(id=>ids.get(id)!),
    ...(old.get(ids.get(role.roleId)!)?.childDraftId?{childDraftId:old.get(ids.get(role.roleId)!)!.childDraftId}:{})})),handoffs:suggestion.handoffs.map(item=>({...item,from:ids.get(item.from)!,to:ids.get(item.to)!}))};
}
const approachLabel={reuse:"Reuse existing assistant",improve:"Improve existing skill",create:"Create new assistant",undecided:"Approach to discuss"};
export function CreatorTeamPlan({draftId,suggestion,busy}:{draftId:string;suggestion?:TeamPlan;busy:boolean}){
  const cache=useQueryClient();
  const navigate=useNavigate();
  const key=["assistant-creator-setup",draftId];
  const read=useQuery({queryKey:key,queryFn:()=>readCreatorSetup(draftId),retry:false});
  const chart=useOrgChart();
  const [problem,setProblem]=useState<string>();
  const [linkChoice,setLinkChoice]=useState<Record<string,string>>({});
  const team=read.data?.setup?.team;
  const status=useQuery({queryKey:["creator-team-status",draftId,read.data?.setupRevision],queryFn:()=>creatorTeamStatus(draftId,read.data!.setupRevision),enabled:!!team,retry:false,refetchOnWindowFocus:true});
  const candidate=suggestion?proposedTeam(suggestion,team):undefined;
  const sameSuggestion=!!candidate&&!!team&&JSON.stringify(candidate)===JSON.stringify(team);
  const [applied,setApplied]=useState<string>();
  const suggestionKey=suggestion?JSON.stringify(suggestion):undefined;
  const saved=useMutation({mutationFn:(next:TeamPlan)=>saveCreatorSetup(draftId,read.data!.setupRevision,{...read.data!.setup,purpose:"organization",team:next}),
    onSuccess:data=>{cache.setQueryData(key,data);void cache.invalidateQueries({queryKey:["assistant-creator-drafts"]});setProblem(undefined);},onError:()=>setProblem("The team plan could not be saved. Check the saved plan before trying again.")});
  const link=useMutation({mutationFn:(role:TeamRole)=>linkCreatorTeamRole(draftId,read.data!.setupRevision,role.roleId),onSuccess:(result,role)=>{
    cache.setQueryData(key,result);void cache.invalidateQueries({queryKey:["assistant-creator-drafts"]});
    const linked=result.setup.team?.roles.find(item=>item.roleId===role.roleId);
    if(!linked?.childDraftId){setProblem("The role draft was not available. Check the plan again.");return;}
    openRole(linked,result.setup.team?.brief??"");
  },onError:()=>setProblem("The role draft could not be opened. Check the saved plan and try again.")});
  function openRole(linked:TeamRole,brief:string){
    if(!linked.childDraftId)return;
    const destination=linked.approach==="improve"&&linked.assistantId?skillCreatorEntry(linked.assistantId,linked.childDraftId,"improve"):`/org/new-lead?draft=${linked.childDraftId}`;
    navigate(destination,{state:{from:organizationCreatorEntry(draftId),teamDraftId:draftId,teamRoleId:linked.roleId,teamRoleBrief:`Help me ${linked.approach==="create"?"create":"improve"} the ${linked.label} assistant. Its purpose: ${linked.purpose}\nTeam goal: ${brief}`}});
  }
  const disabled=busy||saved.isPending||link.isPending||!read.isSuccess||read.data.setup?.purpose!=="organization";
  const people=chart.data?.leads??{};
  const childLabel={unlinked:"Role setup not started",reserved:"Role draft reserved",started:"Role setup started",saved:"Skill saved; check actual assistant and settings",mismatch:"Role draft no longer matches"};
  const handoffLabel={unlinked:"Link both assistants",inactive:"An assistant is inactive",watching:"Sender is in Watches",denied:"Direct communication is not allowed",proposes:"May propose communication; approval is required",acts:"Initial communication allowed; work permissions still apply"};
  const nextRole=team?.roles.find(role=>{const current=status.data?.teamStatus.roles.find(item=>item.roleId===role.roleId);return (role.approach==="create"||role.approach==="improve")&&(!current||current.child!=="saved");});
  const roleLabel=(id:string)=>team?.roles.find(role=>role.roleId===id)?.label??"Unresolved role";
  function choosePlan(){
    if(!candidate||disabled)return;
    saved.mutate(candidate,{onSuccess:()=>setApplied(suggestionKey)});
  }
  function associate(role:TeamRole){
    const assistantId=linkChoice[role.roleId];
    if(!assistantId||!team||!people[assistantId]||team.roles.some(other=>other.roleId!==role.roleId&&other.assistantId===assistantId))return;
    saved.mutate({...team,roles:team.roles.map(item=>item.roleId===role.roleId?{...item,assistantId}:item)});
  }
  return <div className="creator-overview-content creator-team-plan" data-testid="creator-team-plan">
    {read.isPending&&<p role="status">Loading saved plan…</p>}
    {(read.isError||problem)&&<div role="alert"><p>{problem??"The saved plan is unavailable."}</p><button className="btn-outline" type="button" onClick={()=>{setProblem(undefined);void read.refetch();}}>Check again</button></div>}
    {suggestion&&!sameSuggestion&&applied!==suggestionKey&&<section className="creator-section"><h3>{team?"Suggested plan changes":"Suggested team"}</h3><p>{suggestion.brief}</p><ul>{suggestion.roles.map(role=><li key={role.roleId}><strong>{role.label}</strong> · {approachLabel[role.approach]}<br/>{role.purpose}</li>)}</ul>
      {candidate?<button className="btn-primary" type="button" disabled={disabled} onClick={choosePlan}>{saved.isPending?"Saving…":"Save team plan"}</button>:<p role="alert">The suggestion changes a linked role. Ask Claude to keep the existing role and propose the remaining changes separately.</p>}
    </section>}
    {!team&&!suggestion&&!read.isPending&&<p>Describe what you want to achieve. You can discuss one assistant, an existing setting or a whole team. A team plan appears here when you need one.</p>}
    {team&&<section className="creator-section"><h3>Saved team plan</h3><p>{team.brief}</p>{nextRole&&<p><strong>Next role to set up</strong> · {nextRole.label}</p>}<p className="org-meta">{team.roles.length} {team.roles.length===1?"role":"roles"} · review each role before setup</p>
      {status.isError&&<p role="alert">Current role and communication status is unavailable. <button type="button" className="btn-outline" onClick={()=>void status.refetch()}>Check again</button></p>}
      {team.roles.map(role=>{const live=status.data?.teamStatus.roles.find(item=>item.roleId===role.roleId);const assistant=role.assistantId?people[role.assistantId]:undefined;return <section key={role.roleId} className="creator-team-role"><h4>{role.label}</h4><p>{role.purpose}</p><p className="org-meta">{approachLabel[role.approach]}{assistant?` · ${assistant.name}`:role.assistantId?" · Assistant unavailable":""}</p>
        {live?<p className="org-meta">{live.status==="active"?`Assistant exists · ${live.stage??"stage unavailable"}`:live.status==="unlinked"?"Assistant not linked":`Assistant ${live.status}`}{role.approach!=="reuse"&&<> · {childLabel[live.child]}</>}</p>:<p className="org-meta">{status.isError?"Current role status unavailable":"Checking current role status…"}</p>}
        {!!role.needs.length&&<p className="org-meta">Depends on {role.needs.map(roleLabel).join(", ")}</p>}
        {role.approach==="reuse"&&role.assistantId&&assistant&&<Link className="btn-outline" to={`/org/assistants/${encodeURIComponent(role.assistantId)}`}>Open assistant</Link>}
        {(role.approach==="create"||role.approach==="improve")&&<button type="button" className={nextRole?.roleId===role.roleId?"btn-primary":"btn-outline"} disabled={disabled||role.approach==="improve"&&!assistant} onClick={()=>role.childDraftId?openRole(role,team.brief):link.mutate(role)}>{role.childDraftId?"Resume role setup":role.approach==="create"?"Create assistant":"Review and improve skill"}</button>}
        {role.approach==="create"&&role.childDraftId&&!role.assistantId&&<details><summary>Link a created assistant</summary><p>Choose the assistant you actually set up for this role.</p><MenuSelect aria-label={`Assistant for ${role.label}`} value={linkChoice[role.roleId]??""} onChange={id=>setLinkChoice(prev=>({...prev,[role.roleId]:id}))}><option value="">Choose assistant</option>{Object.entries(people).filter(([id,value])=>value.status==="active"&&!team.roles.some(other=>other.assistantId===id)).map(([id,value])=><option key={id} value={id}>{value.name}</option>)}</MenuSelect><button type="button" className="btn-outline" disabled={disabled||!linkChoice[role.roleId]} onClick={()=>associate(role)}>Link assistant</button></details>}
      </section>;})}
      {!!team.handoffs.length&&<section><h3>Planned handoffs</h3><p>These describe the intended workflow. Verify communication grants, reviews and access before work starts.</p>{team.handoffs.map((handoff,index)=><p key={index}><strong>{roleLabel(handoff.from)} → {roleLabel(handoff.to)}</strong><br/>{handoff.brief}<br/><span className="org-meta">{status.data?.teamStatus.handoffs.find(row=>row.from===handoff.from&&row.to===handoff.to)?handoffLabel[status.data.teamStatus.handoffs.find(row=>row.from===handoff.from&&row.to===handoff.to)!.status]:"Permission not verified"}</span></p>)}</section>}
      {!!team.openQuestions.length&&<section><h3>Open questions</h3><ul>{team.openQuestions.map((question,index)=><li key={index}>{question}</li>)}</ul></section>}
    </section>}
  </div>;
}
