/*
 * sw-board.ts — the changes and campaigns of a Shipwright 2.0 project in the
 * board's existing task and campaign shapes. Nothing here is stored: the cards
 * are rebuilt from the status snapshot and are read-only (`readOnly`), because
 * the WebUI has no session behind them and launches nothing for them; only the
 * board column is the user's (`sw-board-store.ts`).
 *
 * The 2.0 next step is shown with the card's existing status:
 *   delivered                 -> session state done
 *   the agent works           -> active (also when the export cannot tell whether a run works)
 *   no run works on it        -> idle
 *   your decision is needed   -> idle, task state "waiting"
 *   a check blocks            -> idle, task state "blocked" (a fix a run works on is not blocked)
 */

import { getConfig } from "../config.js";
import { swLateCardNotes } from "./sw-late-failures.js";
import type { ExternalTask } from "./sdk-sessions-store.js";
import type { Campaign, CampaignStep, CampaignStepStatus } from "./campaign-types.js";
import { swApprovalWait } from "./sw-approval.js";
import { keptTitle } from "./sw-kept-titles.js";
import { swReopenFields, type SwReopenFields } from "./sw-reopen.js";
import { swCampaignRun, type SwCampaignLastRun, type SwClient } from "./sw-campaign.js";
import { hasSwEntry, shipwrightVersionOf } from "./shipwright-version.js";
import { getSharedSwBoardStore, swCardColumn, type SwBoardStore } from "./sw-board-store.js";
import type { SwCampaign, SwCampaignMember, SwChange, SwSnapshot, SwStatusReader } from "./sw-status-reader.js";
import type { ProjectSettings } from "../types/project.js";

export const SW_MISSING_REASON = "This folder does not contain Shipwright 2.0: there is no sw.py in its root.";

export interface SwProject {
  id: string;
  path: string;
  settings?: Pick<ProjectSettings, "shipwrightVersion"> & { color?: string };
}

/** `statusReadAt`: when the status behind the card was read (its age). `swUnavailable`: why `sw` could not read it. */
export type SwTaskCard = ExternalTask & SwReopenFields & { readOnly: true; readOnlyNote?: string; statusReadAt?: string; swUnavailable?: string };

export function isSwProject(project: SwProject): boolean {
  return shipwrightVersionOf(project.settings) === "2.0";
}

/** What the Codex completion check may look at: nothing for a 2.0 project, its oracle reads 1.0 files. */
export function completionCheckProject(
  project: (SwProject & { synthesized?: boolean }) | undefined,
): { path: string } | undefined {
  if (!project || project.synthesized || isSwProject(project)) return undefined;
  return { path: project.path };
}

/** The snapshot of a 2.0 project; without `sw.py` nothing is run. */
export function readSwSnapshot(
  project: SwProject,
  reader: SwStatusReader,
  hasEntry: (projectPath: string) => boolean = hasSwEntry,
  board = false,
): SwSnapshot {
  if (!hasEntry(project.path)) return { status: null, error: SW_MISSING_REASON };
  return reader.read(project.path, board);
}

interface CardInput {
  key: string;
  title: string;
  state: ExternalTask["state"];
  taskStateId?: string;
  note?: string | null;
  date?: string | null;
  revision?: string | null;
  activityMs?: number;
  client?: unknown;
}

function card(project: SwProject, input: CardInput): SwTaskCard {
  return {
    taskId: `sw:${project.id}:${input.key}`,
    // The card's commit marker shows the first characters of this field.
    sessionUuid: input.revision ?? "",
    cwd: project.path,
    pluginDirs: [],
    projectId: project.id,
    title: input.title,
    state: input.state,
    taskStateId: input.taskStateId,
    runtime: input.client === "codex" ? "codex" : "claude",
    createdAt: input.date ?? "",
    ...(input.activityMs === undefined ? {} : { lastJsonlSeenMtimeMs: input.activityMs }),
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
    readOnly: true,
    readOnlyNote: input.note ?? undefined,
  };
}

/** What the export also says about a change; the status parser does not check these, so they are checked on use. */
type ExportedChange = SwChange & {
  title?: unknown;
  last_activity?: unknown;
  /** A defect repair (`sw start --fix`); an older core says nothing. */
  fix?: unknown;
  client?: unknown;
  run_active?: unknown;
  question?: { question?: unknown } | null;
  confirmation?: { question?: unknown; answer?: unknown } | null;
};

/** `clarify` waits only once it has asked: a question, or a confirmation with no answer yet. */
function hasAsked(change: ExportedChange): boolean {
  return Boolean(change.question?.question) || Boolean(change.confirmation?.question && !change.confirmation.answer);
}

/** The short name the export gives a change, else its id. */
function swTitle(change: { id: string; title?: unknown }): string {
  return (typeof change.title === "string" && change.title.trim()) || change.id;
}

/** When the last recorded step happened; the card's and the task page's "last active". */
function activityMs(change: ExportedChange): number | undefined {
  const ms = typeof change.last_activity === "string" ? Date.parse(change.last_activity) : Number.NaN;
  return Number.isFinite(ms) ? ms : undefined;
}

/** When a change last moved: its last activity, or its delivery where the merge came later. */
function movedMs(change: ExportedChange | undefined): number | undefined {
  if (!change) return undefined;
  const times = [activityMs(change), Date.parse(change.delivery?.date ?? "")].filter((ms): ms is number => Number.isFinite(ms));
  return times.length > 0 ? Math.max(...times) : undefined;
}

function changeCard(project: SwProject, change: ExportedChange): SwTaskCard {
  const title = keptTitle(project.path, change, swTitle(change));
  const base = { key: change.id, title, note: swApprovalWait(change) ?? change.reason ?? change.intent, activityMs: activityMs(change), client: change.client };
  const delivery = change.delivery;
  if (change.unavailable) {
    const state = delivery?.status === "delivered" ? "done" : "idle";
    const unread = card(project, { ...base, state, taskStateId: "blocked", note: change.unavailable, date: delivery?.date });
    return { ...unread, swUnavailable: change.unavailable };
  }
  if (delivery?.status === "delivered") {
    return card(project, { ...base, note: change.intent, state: "done", date: delivery.date, revision: delivery.revision });
  }
  const stopped = change.next_step === "stop";
  const decision = (change.next_step === "clarify" && hasAsked(change)) || (stopped && (change.open_decisions?.length ?? 0) > 0);
  if (decision) return card(project, { ...base, state: "idle", taskStateId: "waiting" });
  // A running loop works on a fix; without one a failed check waits.
  const fixing = change.next_step === "fix" && change.run_active !== true;
  if (stopped || change.stop || fixing || !change.next_step) {
    return card(project, { ...base, state: "idle", taskStateId: "blocked" });
  }
  // Unknown (an older core, or a checkout it cannot read) keeps the running indicator.
  return card(project, { ...base, state: change.run_active === false ? "idle" : "active" });
}

/** A card that stands for the project as a whole: still reading, or why not. */
function noticeCard(project: SwProject, key: string, title: string, failed: boolean): SwTaskCard {
  return card(project, {
    key: `:${key}`,
    title,
    note: title,
    state: failed ? "idle" : "active",
    taskStateId: failed ? "blocked" : undefined,
  });
}
/** Stands until the first read of the project ends; the client asks again soon. */
const readingCard = (project: SwProject): SwTaskCard & { swPending: true } => ({
  ...noticeCard(project, "status", "Reading the Shipwright 2.0 status…", false),
  swPending: true,
});

export function swTaskCards(
  project: SwProject,
  snapshot: SwSnapshot,
  board: Pick<SwBoardStore, "load"> & Partial<Pick<SwBoardStore, "columns">> = getSharedSwBoardStore(),
  dataDir: string = getConfig().registryDir,
): SwTaskCard[] {
  const notices: SwTaskCard[] = [];
  if (snapshot.error) {
    // The missing-program sentence stands alone so the card shows it whole.
    const reason =
      snapshot.error === SW_MISSING_REASON ? SW_MISSING_REASON : `Shipwright 2.0 status could not be read: ${snapshot.error}`;
    notices.push(noticeCard(project, "status", reason, true));
  } else if (!snapshot.status) {
    notices.push(readingCard(project));
  }
  const status = snapshot.status;
  if (!status) return notices;
  for (const campaign of status.campaigns ?? [])
    if (campaign.reason) notices.push(noticeCard(project, `campaign:${campaign.id}`, campaign.reason, true));
  const [kept, placed] = [board.load(project.path), board.columns?.(project.path) ?? {}];
  const failed = swLateCardNotes(dataDir, project.id);
  const cards = [...notices, ...status.changes.map((change: ExportedChange) => {
    const built = changeCard(project, change);
    const boardColumn = swCardColumn(placed[change.id], built.state === "done");
    return { ...built, ...(boardColumn ? { boardColumn } : {}), ...(change.fix === true ? { swFix: true as const } : {}), ...swReopenFields(change, status.changes, (c) => keptTitle(project.path, c, swTitle(c))), ...kept[change.id], ...failed(change) };
  })];
  const { readAt } = snapshot;
  return readAt ? cards.map((c) => ({ ...c, statusReadAt: readAt })) : cards;
}

/** A change that exists reads what its board card reads; without one nothing runs. */
function stepStatus(member: SwCampaignMember, shown: CampaignStep["card"]): CampaignStepStatus {
  if (member.state === "delivered") return "complete";
  if (shown?.taskStateId === "waiting") return "pending";
  if (member.unavailable) return "failed";
  if (member.stop || shown?.taskStateId === "blocked") return "escalated";
  return shown?.state === "active" ? "in_progress" : "pending";
}

/** What a member says beyond its step state; a change that exists has a board card and a task page. */
function memberFacts(
  member: SwCampaignMember,
  delivered: Set<string>,
  change: ExportedChange | undefined,
  projectId: string,
): Partial<CampaignStep> & Pick<CampaignStep, "status"> {
  const { state, taskStateId } = change ? changeCard({ id: projectId, path: "" }, change) : ({} as Partial<SwTaskCard>);
  const shown = state ? { state, taskStateId } : undefined;
  // Without a change, "under way" is a bare branch: the export says why in `reason`.
  const bare = !change && member.state === "under way" ? member.reason : null;
  const note = [...new Set([member.unavailable, member.stop, bare].filter(Boolean))].join("\n");
  const waitsFor = member.missing_predecessors ?? member.depends_on.filter((id) => !delivered.has(id));
  return {
    status: stepStatus(member, shown),
    ...(shown ? { card: shown, taskId: `sw:${projectId}:${member.id}` } : {}),
    ...(member.state === "can start now" ? { swState: "ready" as const } : {}),
    ...(member.state === "waits" ? { swState: "waiting" as const, waitsFor } : {}),
    ...(note ? { note } : {}),
  };
}

/** What the server itself knows of a campaign's runs (core/sw-campaign.ts). */
export interface SwCampaignRuns {
  client: SwClient;
  last: (campaignId: string) => SwCampaignLastRun | null;
  /** Why an early-answered start did not work, unless a member moved since. */
  late?: (campaignId: string, activity: Array<number | undefined>) => string | null;
}

function campaignView(
  campaign: SwCampaign,
  changes: Map<string, ExportedChange>,
  projectId: string,
  runs: SwCampaignRuns,
  readAt: string | undefined,
): Campaign & { readOnly: true } {
  const delivered = new Set(campaign.changes.filter((m) => m.state === "delivered").map((m) => m.id));
  const steps: CampaignStep[] = campaign.changes.map((member) => ({
    id: member.id,
    slug: member.id,
    title: member.intent,
    statusSource: "status_json",
    specPath: null,
    commit: null,
    branch: null,
    planFirst: false,
    dependsOn: member.depends_on,
    delivered: member.state === "delivered",
    ...memberFacts(member, delivered, changes.get(member.id), projectId),
  }));
  const done = steps.filter((s) => s.status === "complete").length;
  const startable = campaign.changes.find((m) => m.state === "can start now")?.id;
  const next = steps.find((s) => s.id === startable);
  const activity = campaign.changes.map((member) => movedMs(changes.get(member.id)));
  return {
    slug: campaign.id,
    intent: "",
    branchStrategy: null,
    expandsTriage: null,
    status: steps.length > 0 && done === steps.length ? "complete" : "active",
    provenance: { statusSource: "status_json", degraded: false, statusJsonState: "ok", campaignMdUnreadable: false },
    steps,
    done,
    total: steps.length,
    nextPending: next ? { id: next.id, specPath: null } : null,
    readOnly: true,
    ...swCampaignRun(campaign, runs.client, { last: runs.last(campaign.id), readAt, activity, late: runs.late?.(campaign.id, activity) }),
  };
}

/** The cards of every listed project; one unreadable project never fails the others. */
export function swCardsFor(projects: SwProject[], reader: SwStatusReader): SwTaskCard[] {
  return projects.filter(isSwProject).flatMap((project) => {
    try {
      return swTaskCards(project, readSwSnapshot(project, reader, hasSwEntry, true));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return [noticeCard(project, "status", `Shipwright 2.0 status could not be shown: ${reason}`, true)];
    }
  });
}

/** Campaigns with a readable plan; an unreadable one is a card (`swTaskCards`). */
export function swCampaigns(
  snapshot: SwSnapshot,
  projectId: string,
  runs: SwCampaignRuns = { client: "claude", last: () => null },
): Array<Campaign & { readOnly: true }> {
  const changes = new Map<string, ExportedChange>((snapshot.status?.changes ?? []).map((c) => [c.id, c]));
  return (snapshot.status?.campaigns ?? []).filter((c) => !c.reason).map((c) => campaignView(c, changes, projectId, runs, snapshot.readAt));
}
