import { creatorTeam, type TeamPlan } from "./creator-team-contract.js";
import { maintenanceReview } from "./creator-maintenance-contract.js";
export type CreatorLibrarySelection = { name: string; references: string[] };
export type CreatorSummary = { intent: string; capabilities: string[]; openQuestions: string[]; setup?: Record<string,string>; maintenance?: NonNullable<ReturnType<typeof maintenanceReview>>; team?: TeamPlan };
export type CreatorPendingAction = { kind: "research"; topic: string; revision: number } | { kind: "build"; revision: number };
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const bounded = (value: unknown, cap: number): value is string => typeof value === "string" && value.length <= cap;
const strings = (value: unknown, count: number, cap: number): value is string[] => Array.isArray(value) && value.length <= count && value.every(item => bounded(item, cap));

export function creatorLibrarySelection(value: unknown): CreatorLibrarySelection | null {
  if (!record(value) || Object.keys(value).length !== 2 || !bounded(value.name, 64) || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value.name) ||
    !strings(value.references, 64, 160) || !value.references.every(ref => /^references\/[A-Za-z0-9][A-Za-z0-9_-]{0,95}\.md$/.test(ref)) || new Set(value.references).size !== value.references.length) return null;
  return { name: value.name, references: value.references };
}
export function creatorSummary(value: unknown): CreatorSummary | null {
  if (!record(value) || Object.keys(value).some(key=>!["intent","capabilities","openQuestions","setup","maintenance","team"].includes(key)) || !bounded(value.intent, 320) || !strings(value.capabilities, 32, 160) || !strings(value.openQuestions, 6, 240)) return null;
  let setup:Record<string,string>|undefined;
  if(value.setup!==undefined){
    if(!record(value.setup)) return null;
    const allowed=["name","purpose","context","permissions","observation","outputName","approver","reportsTo","skill","stage","mode"];
    setup={};
    for(const [key,item] of Object.entries(value.setup)){
      if(!allowed.includes(key)||!bounded(item,6000)) return null;
      if(key==="stage"&&!["watches","proposes","acts"].includes(item)) return null;
      if(key==="mode"&&!["assistant","watcher","skill","improve","learnings"].includes(item)) return null;
      setup[key]=item;
    }
  }
  const maintenance = value.maintenance === undefined ? undefined : maintenanceReview(value.maintenance);
  if (maintenance === null) return null;
  const team=value.team===undefined?undefined:creatorTeam(value.team,true);
  if(team===null)return null;
  return { intent: value.intent, capabilities: value.capabilities, openQuestions: value.openQuestions, ...(setup?{setup}:{}), ...(maintenance ? {maintenance} : {}), ...(team?{team}:{}) };
}
export function creatorPendingAction(value: unknown, revision: number): CreatorPendingAction | null {
  if (!record(value) || value.revision !== revision) return null;
  if (value.kind === "build" && Object.keys(value).length === 2) return { kind: "build", revision };
  if (value.kind === "research" && Object.keys(value).length === 3 && bounded(value.topic, 120) && value.topic.trim().length >= 3 && !/[\u0000-\u001f\u007f]/.test(value.topic)) return { kind: "research", topic: value.topic, revision };
  return null;
}
