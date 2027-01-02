import type { SetupSuggestionTarget } from "../../../lib/setupSuggestions";
import { SavedSetupReminders, type CurrentSetting } from "./SetupReminders";
import { Activity, BookOpen, CircleCheck, Clock, Folder, ShieldCheck, Wallet, type LucideIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { assistantKeys, fetchAssistantSkillOverview, type AssistantPageView } from "../../../lib/assistantApi";
import { assistantChatKey, listAssistantChats } from "../../../lib/assistantChatApi";
import { DAEMON_STATUS_QUERY_KEY, fetchDaemonStatus } from "../../../lib/assistantWizardApi";
import { fetchObservationStatus } from "../../../lib/observationApi";
import { fetchAssistantWork, workKey } from "../../../lib/workApi";
import { ProfileRowContent, Sheet } from "./assistantBits";
import { daemonStatusLabel } from "../OrgDaemonControls";
import { wakeText } from "./AssistantSettings";

interface Row {icon:LucideIcon;title:string;description:string;to:string;attention?:boolean;operating?:boolean;targets?:SetupSuggestionTarget[]}

export function AssistantReadiness({view,visible}:{view:AssistantPageView;visible:boolean}) {
  const {state}=useLocation();
  const daemon=useQuery({queryKey:DAEMON_STATUS_QUERY_KEY,queryFn:({signal})=>fetchDaemonStatus(signal),enabled:visible,retry:false,staleTime:30_000});
  const observation=useQuery({queryKey:["org","observation-status",view.id],queryFn:({signal})=>fetchObservationStatus(view.id,signal),enabled:visible,retry:false});
  const overview=useQuery({queryKey:[...assistantKeys.overview(view.id),view.skill],queryFn:({signal})=>fetchAssistantSkillOverview(view.id,view.skill,signal),enabled:visible,retry:false,refetchOnWindowFocus:false});
  const chats=useQuery({queryKey:[...assistantChatKey,"list","",false],queryFn:()=>listAssistantChats(),enabled:visible,retry:false});
  const work=useQuery({queryKey:workKey(view.id),queryFn:()=>fetchAssistantWork(view.id),enabled:visible&&view.stage!=="watches",retry:false});
  const watcher=view.stage==="watches";
  const sourceProblems=[observation.data?.claude?.problem,observation.data?.codex?.problem].some(problem=>problem&&problem!=="not_configured");
  const wakeProblem=observation.data?.wake?.state!==undefined&&observation.data.wake.state!=="started";
  const contexts=chats.data?.contexts?.filter(context=>context.assistantIds.includes(view.id));
  const baseline=overview.data?.skill===view.skill?overview.data.baseline:undefined;
  const rows:Row[]=[
    {icon:ShieldCheck,title:"Role and status",operating:true,targets:["stage"],description:view.status==="inactive"?"Inactive · starts are paused":watcher?"Active · Watches":view.stage==="acts"?"Active · Acts":"Active · Proposes",to:view.status==="inactive"?"?tab=settings&setting=status":"?tab=settings&setting=role",attention:view.status==="inactive"},
    {icon:Activity,title:"Leadwright",operating:true,description:daemon.isError?"Status could not be checked":daemon.isPending?"Checking status…":daemonStatusLabel(daemon.data),to:"/org",attention:daemon.isError||!!daemon.data&&(daemon.data.status!=="running"||!!daemon.data.transition||!!daemon.data.startFailed)},
    {icon:Wallet,title:"Budget",operating:true,targets:["budget"],description:view.budgetUsd===0?"Starts stopped by the configured budget":view.budgetUsd===null?"No weekly cap configured":`$${view.budgetUsd} per 7 days configured`,to:"?tab=settings&setting=budget",attention:view.budgetUsd===0},
    {icon:Clock,title:"Timing",targets:["schedule"],description:view.schedules?`${view.schedules.observation.length} observation · ${view.schedules.work.length} work${watcher&&view.schedules.work.length?" (inactive)":""}`:watcher?`Observation: ${wakeText(view.wake)} · work inactive`:wakeText(view.wake),to:"?tab=settings&setting=schedule"},
    {icon:BookOpen,title:"Skill",targets:["skill"],description:watcher&&view.bundledObserver?"Bundled observer · specialised skill optional":overview.isError?"Skill could not be checked":overview.isPending?"Checking skill…":baseline==="present"?"Skill and recorded baseline available":baseline==="absent"?"Skill available · no recorded baseline":"Skill baseline status unknown",to:"?tab=settings&setting=skill",attention:!view.bundledObserver&&(overview.isError||(overview.isSuccess&&(baseline===undefined||baseline==="unknown")))},
    {icon:Folder,title:"File access",targets:["permissions"],description:`${view.readRoots.length} read ${view.readRoots.length===1?"folder":"folders"} · ${view.writeRoots.length} write ${view.writeRoots.length===1?"folder":"folders"} configured`,to:"?tab=settings&setting=files"},
    {icon:Activity,title:"Observation",targets:["observation"],description:observation.isError?"Status could not be checked":observation.isPending?"Checking sources…":sourceProblems||wakeProblem?"A source or scheduled start needs attention":"See configured sources and last scan",to:"?tab=learning&observation=edit",attention:observation.isError||sourceProblems||wakeProblem},
    {icon:BookOpen,title:"Learning focus",targets:["focus"],description:view.learningFocus?.objective?"Structured learning focus configured":view.watcherFocus?"Learning focus configured":"No specific focus configured",to:"?tab=learning"},
    {icon:Folder,title:"Contexts",targets:["context"],description:chats.isError?"Contexts could not be checked":chats.isPending?"Checking contexts…":contexts?.length?`${contexts.length} assigned`:"None assigned · optional",to:"?tab=settings&setting=contexts",attention:chats.isError},
  ];
  if(!watcher)rows.push({icon:ShieldCheck,title:"Work and reviews",targets:["plan","reviews"],description:work.isError?"Current configuration could not be checked":work.isPending?"Checking process…":work.data?.planCurrent===false?"Process needs review":work.data?`${work.data.reviewRules.length} review rules · ${work.data.workPlan?.length??0} planned steps`:"Work and reviews unavailable",to:"?tab=process",attention:work.isError||(work.isSuccess&&!work.data)||work.data?.planCurrent===false});
  // Classify only what the current structured settings prove. A reminder's
  // free-form wording can be more specific than an existing setting, so keep
  // it as an optional note instead of declaring it fulfilled or deleting it.
  const configured: Partial<Record<SetupSuggestionTarget, boolean>> = {
    context: chats.isSuccess && !!contexts?.length,
    permissions: view.readRoots.length + view.writeRoots.length > 0,
    observation: observation.isSuccess && !sourceProblems && !wakeProblem &&
      [observation.data?.claude, observation.data?.codex].some(source => !!source && source.problem === null),
    focus: !!(view.learningFocus?.objective || view.watcherFocus),
    skill: !view.bundledObserver && overview.isSuccess && (baseline==="present"||baseline==="absent"),
    // Active status alone cannot prove the role mentioned in a free-text note.
    stage: false,
    reviews: work.isSuccess && !!work.data?.reviewRules.length,
    plan: work.isSuccess && work.data?.planCurrent !== false && !!work.data?.workPlan?.length,
    // A generic schedule note may describe either observation or work. A
    // single configured schedule cannot prove that both are covered.
    schedule: !!(view.schedules?.observation.length && view.schedules?.work.length),
    budget: view.budgetUsd !== null && view.budgetUsd > 0,
  };
  const currentSettings: Partial<Record<SetupSuggestionTarget, CurrentSetting>> = {};
  for (const row of rows) for (const key of row.targets ?? []) {
    currentSettings[key] = { description: row.description, configured: !!configured[key] && !row.attention };
  }
  if (watcher) {
    currentSettings.plan = { description:"Work stays inactive while the assistant Watches.", configured:false };
    currentSettings.reviews = { description:"Review activity applies when the assistant handles work.", configured:false };
  }
  const attention=rows.filter(row=>row.attention);
  const checking=daemon.isPending||observation.isPending||overview.isPending||chats.isPending||(!watcher&&work.isPending);
  const operating=rows.filter(row=>row.operating);
  const configuration=rows.filter(row=>!row.operating);
  const renderRow=(row:Row)=><Link key={row.title} to={row.to} state={state} replace={row.to.startsWith("?")} className="assistant-summary-row"><ProfileRowContent icon={row.icon} title={row.title} description={row.description}/></Link>;
  return <Sheet title="Readiness" testId="assistant-readiness" bare studio>
    {attention.length>0?<section aria-label="Needs attention"><h3 className="text-base font-semibold">Needs attention</h3>{attention.map(renderRow)}</section>:<p className="flex items-center gap-2 py-2 m-0" role="status">{checking?<Activity size={18} aria-hidden="true"/>:<CircleCheck size={18} aria-hidden="true"/>}{checking?"Checking current readiness…":"No outstanding readiness issues found"}</p>}
    <details className="assistant-readiness-details">
      <summary className="assistant-summary-row"><ProfileRowContent icon={Activity} title="Operating status" description="Stage, runtime and budget"/></summary>
      {operating.map(renderRow)}
    </details>
    <details className="assistant-readiness-details">
      <summary className="assistant-summary-row"><ProfileRowContent icon={ShieldCheck} title="Current configuration" description="Skill, access, timing and other settings"/></summary>
      {configuration.map(renderRow)}
    </details>
    <SavedSetupReminders view={view} currentSettings={currentSettings}/>
  </Sheet>;
}
