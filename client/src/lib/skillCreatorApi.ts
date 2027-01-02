import type { AssistantSchedules } from "./assistantSchedules";
export type TeamRole = {roleId:string;label:string;purpose:string;approach:"reuse"|"improve"|"create"|"undecided";assistantId?:string;childDraftId?:string;needs:string[]};
export type TeamPlan = {brief:string;roles:TeamRole[];handoffs:{from:string;to:string;brief:string}[];openQuestions:string[]};
import type { SetupSuggestion } from "./setupSuggestions";
import { decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";

export type CreatorStep = { name: string; config: Record<string, unknown>; transform: { code: string; tests: { input: string; expected: string }[] } };
export type SkillPlan = {
  name: string; intent: string; capabilities: string[]; scenarios: string[]; boundaries: string[]; instructions: string;
  processOutline?: string[];
  step?: CreatorStep;
  steps?: CreatorStep[];
};
export type CreatorLearningRef = { line: number; hash: string };
export type CreatorLearningSource = { assistantId: string; learnings: CreatorLearningRef[] };
export type CreatorLibrarySkill = { name: string; references: string[] };
export type CreatorPendingAction = { kind: "research"; topic: string; revision: number } | { kind: "build"; revision: number };
export type MaintenanceSource = {id:string;label:string;kind:"skill"|"approved"|"archived"|"shared"|"pending"|"rejected"|"unconfirmed"|"superseded";excerpt:string};
export type MaintenanceFinding = {id:string;kind:string;title:string;recommendation:string;sources:string[];authority:string[];unresolved:boolean};
export type MaintenanceReview = {reviewed:string[];findings:MaintenanceFinding[]};
export type MaintenanceState = {sources:MaintenanceSource[];incomplete:boolean;stale?:true;digest:string;choice?:{token:string;revision:number;review:MaintenanceReview;selected:string[]}};
export type CreatorSummary = { intent: string; capabilities: string[]; openQuestions: string[]; setup?: AssistantCreatorSetup; team?:TeamPlan; maintenance?: MaintenanceReview };
export interface AssistantCreatorSetup {team?:TeamPlan;suggestions?:SetupSuggestion[];title?:string;name?:string;id?:string;purpose?:string;context?:string;permissions?:string;observation?:string;outputName?:string;approver?:string;reportsTo?:string;skill?:string;stage?:"watches"|"proposes"|"acts";mode?:"assistant"|"watcher"|"skill"|"improve"|"learnings";contextId?:string;contextRevision?:number;wizard?:Record<string,unknown> }
export type PreparePhase = "validating" | "testing" | "auditing" | "verifying" | "reused";
export type SkillDraft = {
  creatorPrepareVersion?: 1;
  workspace?: { id: string; directory: string; draft: "draft.json" };
  reviewing?: boolean;
  preparePhase?: PreparePhase;
  maintenance?: MaintenanceState;
  maintenanceArtifact?: {token:string;changes:string[];remaps:{finding:string;lines:number[];capability:number;scenario:number;treatment:string}[]};
  summary?: CreatorSummary; pendingAction?: CreatorPendingAction; librarySkill?: CreatorLibrarySkill;
  dependencies?: string[]; before?: string; preview?: string; reference?: string; referenceText?: string;
  candidate?: string; restartRequired?: boolean; outcome?:"failed" | "declined" | "clarifying";
  research?: { sources: { title: string; url: string; finding: string }[] };
  coverage?: { lines: number[]; capability: number; treatment: string; unresolved: boolean; incorporated?: boolean }[];
  steps?: CreatorStep[];
  archivedLines?: number[];
  batches?: { themes: { capability: string; guidance: string; lines: number[] }[]; exceptions: string }[];
  revision: number; messages: { role: "user" | "assistant"; text: string }[];
  running?: boolean; base?: string; source?: CreatorLearningSource; plan?: SkillPlan; ready: boolean; folder?: string; audit?: string; costUsd: number | null;
};
type DraftAction = { action: "read" } | { action: "discard" | "save"; revision: number } |
  { action: "turn"; revision: number; message: string; researchTopic?: string; reference?: string; base?: string; source?: CreatorLearningSource } |
  { action: "activate" | "restore" | "saveAndActivate"; revision: number; assistantRevision: number; comparisonId?:string } |
  { action: "import"; revision: number; workspaceId: string } |
  { action: "maintenance-select"; revision:number; workspaceId:string; review:MaintenanceReview; selected:string[] } |
  { action: "attach"; revision: number; workspaceId: string; reference: string } |
  { action: "attach"; revision: number; workspaceId: string; librarySkill: CreatorLibrarySkill };

export type DraftRequest = DraftAction & {draftId?:string};
export type LearningProblem = { line: number; reason: string };
export function skillDraft(request: DraftRequest): Promise<SkillDraft>;
export function skillDraft(request: { action: "inspect"; source: CreatorLearningSource; draftId?:string }): Promise<{ problems: LearningProblem[] }>;
export async function skillDraft(request: DraftRequest | { action: "inspect"; source: CreatorLearningSource; draftId?:string }) {
  const response = await fetch(ORG_API + "/skill-creator", {
    method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(request),
  });
  if (!response.ok) throw await decodeApiError(response);
  return response.json();
}

export async function previousVersion(assistantId: string, skill: string, assistantRevision: number, restore = false) {
  const response = await fetch(ORG_API + "/skill-creator", {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "previous", assistantId, skill, assistantRevision, ...(restore ? { restore: true } : {}) }),
  });
  if (!response.ok) throw await decodeApiError(response);
  return await response.json() as { previous: string | null };
}

export type AmendmentMode = "append" | "restore";
export async function referenceChange(revision: number, name: string, mode: AmendmentMode, approval?: string, draftId?:string) {
  const response = await fetch(ORG_API + "/skill-creator", {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reference", revision, name, mode, ...(approval ? { approval } : {}), ...(draftId?{draftId}:{}) }),
  });
  if (!response.ok) throw await decodeApiError(response);
  return await response.json() as { target: string; before: string; after: string; token: string; written: boolean };
}

export async function creatorDocuments(target?: string,draftId?:string) {
  const response = await fetch(ORG_API + "/skill-creator", {
    method:"POST", cache:"no-store", headers:{ "Content-Type":"application/json" },
    body:JSON.stringify({...(target ? { action:"grantDocument", target, confirm:true } : { action:"documents" }),...(draftId?{draftId}:{})}),
  });
  if (!response.ok) throw await decodeApiError(response);
  return await response.json() as { documents:string[]; added?:string };
}

export async function creatorActivity(revision:number) {
  const response = await fetch(ORG_API + "/skill-creator", {
    method:"POST", cache:"no-store", headers:{ "Content-Type":"application/json" },
    body:JSON.stringify({ action:"activity", revision }),
  });
  if (!response.ok) return null;
  const { activity } = await response.json();
  return ({ researching:"Researching public sources", checking:"Checking the draft", drafting:"Preparing a reply",
    grouping:"Grouping learnings", chatting:"Talking with Claude" } as Record<string,string>)[activity] ?? null;
}

export async function openCreatorChat(request: { revision: number; base?: string; source?: CreatorLearningSource; resume?: true; draftId?:string; assistantSetup?:true; organization?:true; maintenance?:true }): Promise<{ id: string; draft?: SkillDraft }> {
  const response = await fetch(ORG_API + "/skill-creator/chat", {
    method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(request),
  });
  if (!response.ok) throw await decodeApiError(response);
  return response.json();
}



export async function creatorLibrary(): Promise<{ skills: CreatorLibrarySkill[] }> {
  const response = await fetch(ORG_API + "/skill-creator", {
    method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "library" }),
  });
  if (!response.ok) throw await decodeApiError(response);
  return response.json();
}

export async function creatorWorkspaceSummary(id: string): Promise<{ summary: CreatorSummary | null; revision?: number; reviewing?: boolean; preparePhase?: PreparePhase;organizationAction?:OrganizationAction }> {
  const response = await fetch(ORG_API + "/skill-creator/chat/" + encodeURIComponent(id) + "/summary", { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: "{}" });
  if (!response.ok) throw await decodeApiError(response);
  const value = await response.json();
  if (!value || typeof value !== "object" || !Number.isSafeInteger(value.revision) ||
      (value.reviewing !== undefined && typeof value.reviewing !== "boolean") ||
      (value.preparePhase !== undefined && !["validating", "testing", "auditing", "verifying", "reused"].includes(value.preparePhase)) ||
      (value.summary !== null && (!value.summary || typeof value.summary.intent !== "string" ||
      !Array.isArray(value.summary.capabilities) || !Array.isArray(value.summary.openQuestions)))) throw new Error("Skill overview unavailable");
  return value;
}

export type SkillCreatorEntryMode = "improve" | "learnings" | "maintenance";
export interface AssistantCreatorDraft {draftId:string|null;revision:number;setupRevision:number;title:string;workspaceId?:string;sourceAssistantId?:string;learningCount?:number;savedSkill?:string;maintenance?:true;organization?:true;hasTeam?:true}
async function setupRequest<T>(request:object):Promise<T> {
  const response=await fetch(ORG_API+"/skill-creator",{method:"POST",cache:"no-store",headers:{"content-type":"application/json"},body:JSON.stringify(request)});
  if(!response.ok) throw await decodeApiError(response);
  return await response.json();
}
export function skillCreatorEntry(id:string,draftId:string|null,mode:SkillCreatorEntryMode):string {
  return "/org/assistants/"+encodeURIComponent(id)+"/creator/"+(draftId??"legacy")+"?mode="+mode;
}
export function creatorDraftLabel(draft:AssistantCreatorDraft,assistantName?:string):string {
  if (!draft.sourceAssistantId) return draft.title || "Saved creator conversation";
  const count=draft.learningCount??0;
  const title=draft.title===draft.sourceAssistantId ? assistantName || "Saved draft" : draft.title;
  return draft.maintenance ? "Resume skill review · "+title : count===0 ? "Resume improvement · "+title : "Resume skill · "+count+" learning"+(count===1?"":"s")+" · "+title;
}
export const listCreatorDrafts = ()=>setupRequest<{drafts:AssistantCreatorDraft[];sourceDrafts?:true;creatorAdminVersion?:1}>({action:"listDrafts"});
export const readCreatorSetup = (draftId:string)=>setupRequest<{draftId:string;setupRevision:number;setup:AssistantCreatorSetup|null}>({action:"setupRead",draftId});
export const saveCreatorSetup = (draftId:string,setupRevision:number,setup:AssistantCreatorSetup)=>setupRequest<{draftId:string;setupRevision:number;setup:AssistantCreatorSetup}>({action:"setupSave",draftId,setupRevision,setup});

export const linkCreatorTeamRole = (draftId:string,setupRevision:number,roleId:string)=>setupRequest<{draftId:string;setupRevision:number;setup:AssistantCreatorSetup}>({action:"teamLink",draftId,setupRevision,roleId});
export const organizationCreatorEntry=(draftId:string)=>"/org/creator/"+encodeURIComponent(draftId);

export type OrganizationPresentation={kind:"communication";before:{enabled:boolean;recipients:string[]};after:{enabled:boolean;recipients:string[]};names:Record<string,string>}|{kind:"schedules";before:AssistantSchedules;after:AssistantSchedules;legacyWake?:string}|{kind:"document";addition:string}|{kind:"stage";before:string;after:string};
export type OrganizationAction={status:"pending";card:{id:string;target:string;action:string;before:string;after:string;consequence:string;presentation?:OrganizationPresentation}}|{status:"applied"|"declined"|"stale"|"unavailable"|"applying";message:string}|{status:"navigation";assistantId:string;message:string;section?:string};
export async function decideCreatorAction(id:string,cardId:string,decision:"approve"|"decline"):Promise<OrganizationAction>{
  const response=await fetch(ORG_API+"/skill-creator/chat/"+encodeURIComponent(id)+"/approval",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({cardId,decision})});
  if(!response.ok)throw await decodeApiError(response);
  return await response.json();
}

export interface CreatorTeamStatus {roles:{roleId:string;assistantId?:string;revision?:number;status:"unlinked"|"missing"|"active"|"inactive"|"archived";stage?:"watches"|"proposes"|"acts";skill?:string;child:"unlinked"|"reserved"|"started"|"saved"|"mismatch"}[];handoffs:{from:string;to:string;status:"unlinked"|"inactive"|"watching"|"denied"|"proposes"|"acts"}[]}
export const creatorTeamStatus=(draftId:string,setupRevision:number)=>setupRequest<{teamStatus:CreatorTeamStatus}>({action:"teamStatus",draftId,setupRevision});
