/*
 * assistantWizardApi.ts — the new-assistant wizard's calls (assistant-sessions
 * WU 9A, AS-13) over `/api/org/assistants*`. Every write goes through
 * Leadwright's CLI on the server; the browser never sees the operator secret.
 *
 * Every interface below is a VERBATIM mirror of
 * `server/src/types/org-assistant-wizard.ts` (canonical) — CLAUDE.md DO-NOT #7,
 * guarded by `server/src/types/org-assistant-wizard-schema-sync.test.ts`.
 */

import { ApiError, decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";

export interface CreateAvailabilityView {
  availability: "present" | "cli_ready" | "absent" | "broken";
  reason: string | null;
}

export interface WakeOptionView {
  type: string;
  from: string | null;
  label: string;
  sourceStatus: string | null;
}

export interface WakeOptionsView {
  options: WakeOptionView[];
}

export interface IntentItemView {
  id: string;
  text: string;
}

export interface IntentView {
  purpose: string;
  source?: "derived" | "written";
  confirmed?: boolean;
  capabilities: IntentItemView[];
  scenarios: IntentItemView[];
  nonGoals: IntentItemView[];
}

export interface SkillCheckView {
  skill: string;
  durationMs: number;
  intent: IntentView;
  underControl: boolean;
  changedSinceControl: boolean;
}

export interface CheckTaskCreatedView {
  snapshotDirectory: string;
  taskId: string;
  skill: string;
  assistant: string;
}

export interface CheckTaskResultView {
  taskId: string;
  status: "pending" | "done" | "failed";
  intent: IntentView | null;
  changed: string[];
  skillCommit: string | null;
  resultProblem: boolean;
}

export interface AssistantCreatedView {
  id: string;
  name: string;
  stage: string;
  status: string;
  daemon?: { status: "stopped" | "running" | "unknown"; transition?: "starting" | "stopping"; startFailed?: true };
}

export type DaemonView = NonNullable<AssistantCreatedView["daemon"]>;
export type ObservationHistoryStart = { kind: "now" } | { kind: "all" } | { kind: "date"; at: string };
export type ObservationHistory = { start: ObservationHistoryStart; alias?: string };
export type ClaudeObservation = { sessionId: string; project: string; history?: ObservationHistory };
export type CodexObservation = { threadId: string; rollout?: string; project: string; history?: ObservationHistory };
export type SourceChoice<T> = { mode: "none" } | { mode: "projects"; projects: string[] } | { mode: "sessions"; sessions: T[] };
export type ObservationMode = { learnFromMe: boolean; followWork: boolean };
export interface ObservationSources {
  modes?: Partial<Record<"claude" | "codex", ObservationMode>>;
  claude: SourceChoice<ClaudeObservation>;
  codex: SourceChoice<CodexObservation>;
}
export interface ObservationCatalog {
  nextPage?: string;
  pageChanged?: true;
  projects: string[];
  protectedProjects?: string[];
  claude: (ClaudeObservation & { at: string; title?: string })[];
  codex: (CodexObservation & { at: string; title?: string })[];
  incomplete: boolean;
}
export interface SetupView { setup: "ready" | "missing" | "blocked"; findings: string[]; observerSkill?: string; watcherReady?: true; historyReady?: true }
export interface OnboardingView extends SetupView { canSetup: boolean; projects: { id: string; name: string }[] }
export interface LeadwrightFolderInput { skillRoots: string[]; projectIds: string[]; projectFolders?: string[] }
export interface OnboardingInput extends LeadwrightFolderInput { syncRoots: string[]; localOnly?: true }

const BASE = `${ORG_API}/assistants`;

/** A fetch that never reached the server (offline, server down): the only case that says "couldn't reach". */
export class NetworkError extends Error {
  constructor() {
    super("network");
    this.name = "NetworkError";
  }
}

async function call(url: string, init?: RequestInit): Promise<Response> {
  try {
    // The server starts a Leadwright process only for a request carrying this header (org-assistant-wizard.ts).
    return await fetch(url, { cache: "no-store", ...init, headers: { "x-shipwright-client": "wizard", ...(init?.headers as Record<string, string> | undefined) } });
  } catch {
    throw new NetworkError();
  }
}

async function json<T>(r: Response): Promise<T> {
  if (!r.ok) throw await decodeApiError(r);
  try {
    return (await r.json()) as T;
  } catch {
    // A 2xx whose body is not JSON: the call was answered, so a write may have landed (never "nothing written").
    throw new ApiError("unreadable_reply", r.status, { error: "unreadable_reply", outcomeUnknown: true });
  }
}

const postJson = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export async function fetchCreateAvailability(): Promise<CreateAvailabilityView> {
  return json(await call(`${BASE}/create-availability`));
}

export interface AssistantModelCatalogue {
  models: string[];
  pricedModels: string[];
}

export interface EffectiveAssistantModels {
  legacy: boolean;
  assistantModel: string | null;
  learningModel: string | null;
  assessmentModel: string | null;
}

export async function fetchEffectiveAssistantModels(assistantId?: string): Promise<EffectiveAssistantModels> {
  const data = await json<EffectiveAssistantModels>(await call(`${BASE}/model-options${assistantId ? `?for=${encodeURIComponent(assistantId)}` : ""}`));
  const valid = (value: unknown) => value === null || typeof value === "string" && /^[a-z0-9-]{1,100}$/.test(value);
  if (typeof data?.legacy !== "boolean" || !valid(data.assistantModel) || !valid(data.learningModel) || !valid(data.assessmentModel))
    throw new Error("Effective assistant models unavailable");
  return data;
}

export async function fetchAssistantModelCatalogue(): Promise<AssistantModelCatalogue> {
  const data = await json<AssistantModelCatalogue>(await call(`${BASE}/model-catalogue`));
  if (!Array.isArray(data?.models) || !Array.isArray(data?.pricedModels) ||
      !data.models.every((id) => typeof id === "string") || !data.pricedModels.every((id) => data.models.includes(id)))
    throw new Error("Model catalogue unavailable");
  return data;
}

/** `forId`: an existing assistant's picker (`wake options <id>`, without its own output; WU 9B). */
export async function fetchWakeOptions(forId?: string): Promise<WakeOptionsView> {
  return json(await call(`${BASE}/wake-options${forId ? `?for=${encodeURIComponent(forId)}` : ""}`));
}

export async function fetchSkillCheck(target: string): Promise<SkillCheckView> {
  return json(await call(`${BASE}/skill-check?target=${encodeURIComponent(target)}`));
}

/** `skill`: a skill name or an assistant id; `control`: the control hint's Fix (`--control on`, WU 9B). */
export async function postSkillCheckTask(skill: string, control = false): Promise<CheckTaskCreatedView> {
  return json(await call(`${BASE}/skill-check-task`, postJson(control ? { skill, control: true } : { skill })));
}

/**
 * A write's answer that says it may have applied: never invite a second try (WU 9B, from the 9A
 * review). A write whose fetch failed counts too: the request may have reached the server before
 * the answer was lost (WU 9B external code review).
 */
export function writeOutcomeUnknown(err: unknown): boolean {
  if (err instanceof NetworkError) return true;
  if (!(err instanceof ApiError)) return false;
  if (err.payload.applied === true || err.payload.outcomeUnknown === true) return true;
  // Only an answer this server marked itself (JSON with its own error code) or a 4xx says "nothing written". A proxy's
  // 502/504 page or a restart mid-request answers with no JSON (the decoder's `HTTP <status>`): the write may have landed (WU 14C).
  return err.status >= 500 && /^HTTP \d{3}$/.test(String(err.payload.error ?? ""));
}

export async function fetchSkillCheckTask(taskId: string): Promise<CheckTaskResultView> {
  return json(await call(`${BASE}/skill-check-task/${encodeURIComponent(taskId)}`));
}

export async function postCreateAssistant(id: string, record: Record<string, unknown>, startDaemon = false, watcher = false): Promise<AssistantCreatedView> {
  return json(await call(BASE, postJson({ id, record, ...(watcher ? { watcher: true } : {}), ...(startDaemon ? { startDaemon } : {}) })));
}

export const DAEMON_STATUS_QUERY_KEY = ["org-daemon"] as const;

export async function fetchDaemonStatus(signal?: AbortSignal): Promise<DaemonView> {
  return json(await call(`${BASE}/daemon`, { signal }));
}

export async function postDaemonAction(action: "start" | "stop"): Promise<DaemonView> {
  return json(await call(`${BASE}/daemon/${action}`, postJson(action === "stop" ? { confirm: true } : {})));
}

export async function fetchOrgSetupPresence(): Promise<boolean> {
  const result = await json<{ ready: boolean }>(await call(`${BASE}/setup-presence`));
  return result.ready === true;
}

export interface ClaudeFolderTrustView {
  state: "root_trusted" | "current_trusted" | "needed" | "partial" | "unknown" | "unavailable";
  folder?: string;
}

export async function fetchClaudeFolderTrust(guidance: boolean, signal: AbortSignal): Promise<ClaudeFolderTrustView> {
  return json(await call(`${BASE}/claude-trust${guidance ? "?guidance=1" : ""}`, { signal }));
}

export async function fetchOrgOnboarding(): Promise<OnboardingView> {
  return json(await call(`${BASE}/onboarding`));
}

export async function postOrgOnboarding(input: OnboardingInput): Promise<SetupView> {
  return json(await call(`${BASE}/onboarding`, postJson(input)));
}

export async function postOrgFolderAdditions(input: LeadwrightFolderInput): Promise<SetupView> {
  return json(await call(`${BASE}/onboarding/extend`, postJson(input)));
}

export async function checkReadFolder(folder: string): Promise<{ access: "local" | "protected" | "blocked" | "unknown" }> {
  return json(await call(`${BASE}/read-folder-check`, postJson({ folder })));
}

export interface WatcherReadFolders { readRoots: string[]; protectedReadRoots: string[] }

export async function previewWatcherSources(folders: WatcherReadFolders, session?: string, signal?: AbortSignal, sourcePage?: string): Promise<ObservationCatalog> {
  return json(await call(`${BASE}/watcher-sources`, { ...postJson({ ...folders, session, sourcePage }), signal }));
}

export async function fetchObservationCatalog(session?: string, assistant?: string, sourcePage?: string, signal?: AbortSignal): Promise<ObservationCatalog> {
  const query = new URLSearchParams();
  if (session !== undefined) query.set("session", session);
  if (assistant !== undefined) query.set("assistant", assistant);
  if (sourcePage !== undefined) query.set("page", sourcePage);
  return json(await call(`${BASE}/observation-sources${query.size ? `?${query}` : ""}`, { signal }));
}

export type HistoricalSourceView = { status: "available"; project: string; firstAt: string; lastAt: string; incomplete: boolean } |
  { status: "unavailable" | "incomplete" | "unsupported" };

export async function findHistoricalSource(input: { session: string; client: "claude" | "codex"; project: string } &
  (WatcherReadFolders | { assistant: string }), signal?: AbortSignal): Promise<HistoricalSourceView> {
  return json(await call(`${BASE}/observation-history-source`, { ...postJson(input), signal }));
}
export type CommunicationAccess = {
  rev: number;
  enabled: boolean;
  recipients: string[];
  people: { id: string; name: string }[];
};
export async function fetchCommunication(id: string): Promise<CommunicationAccess | null> {
  const response = await call(`${BASE}/${encodeURIComponent(id)}/communication`);
  if (response.status === 501) return null;
  return json<CommunicationAccess>(response);
}
export async function saveCommunication(id: string, change: Omit<CommunicationAccess, "people">): Promise<{ saved: true }> {
  return json(await call(`${BASE}/${encodeURIComponent(id)}/communication`, postJson(change)));
}

export async function fetchObservationScope(id: string): Promise<{ rev: number; sources: ObservationSources | null; editable: boolean; historyReady?: boolean }> {
  return json(await call(`${BASE}/${encodeURIComponent(id)}/observation-scope`));
}

export type CodexSessionControlRequest = { action: "inspect" } | { action: "save-folders"; revision: number; folders: string[] } |
  { action: "replay"; revision: number };
export type CodexSessionControlView =
  { result: "inspected"; revision: number; candidates: string[]; selected: string[]; incomplete: boolean; replayActive: boolean } |
  { result: "saved" | "queued"; revision: number } | { result: "unsupported" };

export async function controlCodexSession(assistant: string, thread: string, request: CodexSessionControlRequest): Promise<CodexSessionControlView> {
  return json(await call(`${BASE}/${encodeURIComponent(assistant)}/codex-session/${encodeURIComponent(thread)}`, postJson(request)));
}

export async function postObservationScope(id: string, rev: number, sources: ObservationSources): Promise<{ saved: true }> {
  return json(await call(`${BASE}/${encodeURIComponent(id)}/observation-scope`, postJson({ rev, sources })));
}

/**
 * Plain words for a failed call. Only a real network failure says the server
 * could not be reached; a server that answered and refused says so and that
 * nothing was written (WU B2 review carry-over).
 */
export function wizardErrorText(err: unknown, write = false, recheck = "Reload the Org page"): string {
  if (err instanceof NetworkError) {
    return write
      ? `Couldn't reach the server, so it is not known whether this was applied. ${recheck} before trying again.`
      : "Couldn't reach the server. Check that the Command Center is running, then try again.";
  }
  if (!(err instanceof ApiError)) return "Something went wrong. Try again.";
  const p = err.payload;
  // `recheck` names where the result shows (WU 9B, from the 9A review: a task shows on the board, not the Org page).
  if (p.applied === true) return `Leadwright applied it but reported a failure. ${recheck} to see the result before doing anything else.`;
  if (p.outcomeUnknown === true) return `Leadwright did not answer clearly, so it is not known whether this was applied. ${recheck} before trying again.`;
  if (p.reason === "skill-snapshot-unavailable" || p.reason === "skill-snapshot-limit" || p.reason === "skill-backup-unavailable")
    return typeof p.message === "string" && p.message ? p.message : "Leadwright could not verify the private skill backup. No Board draft was created.";
  // Only a refusal the server gave before anything ran (a 4xx) is known to have written nothing.
  const nothingWritten = write && err.status < 500 ? " Nothing was written." : "";
  switch (err.code) {
    case "skill_snapshot_update_needed":
      return "Update Leadwright before creating a protected skill-check draft.";
    case "leadwright_not_configured":
      return "Leadwright is not configured on this server (no Leadwright checkout is set).";
    case "operator_route_refused":
      return "This action is only allowed from the Command Center page itself, opened over https or localhost." + nothingWritten;
    case "operator_secret_unavailable":
      return "Leadwright's operator secret could not be read on the server. Run `leadwright secrets init` once." + nothingWritten;
    case "validation":
      return `Leadwright refused it: ${typeof p.message === "string" && p.message ? p.message : "a value is not valid"}.${nothingWritten}`;
    case "leadwright_transport_failed":
    case "leadwright_failed":
      return "Leadwright did not answer clearly. Try again.";
    case "busy":
      return `Leadwright is busy right now.${nothingWritten} Try again in a moment.`;
    default:
      return `The server refused (${err.code}${typeof p.reason === "string" ? `, ${p.reason}` : ""}).${nothingWritten}`;
  }
}
