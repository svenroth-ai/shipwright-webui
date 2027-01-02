/*
 * sw-mission.ts — the Mission view of a Shipwright 2.0 change, built from the
 * status export. It fills the shapes the view already has: the artifact rail
 * (spec, review, commit) and, in place of a session transcript, a `record`
 * with the stage and the feed cards. Nothing is invented: what the export does
 * not say stays in the view's own empty state.
 */

import { swApprovalWait } from "./sw-approval.js";
import { swCleanText } from "./sw-last-run.js";
import type { ArtifactDescriptor, MissionContext } from "./mission-context/types.js";
import type { SwChangeDetail, SwChangeSnapshot } from "./sw-change-reader.js";
import { stepCards, swStage } from "./sw-mission-steps.js";
import { swReviewRows, text } from "./sw-review-rows.js";

export { swReviewRows, swStage };

export const SW_SPEC_DOCUMENT_ID = "sw-spec";
export const SW_READING = "Reading the Shipwright 2.0 change…";

export type SwStage = "Analyze" | "Spec" | "Build" | "Test" | "Finalize" | "Merge";

export interface SwFeedCard {
  kind: "spec" | "implement" | "test" | "review" | "note" | "user-input" | "delivery";
  text: string;
  commands: string[];
  timestamp?: string;
  explanation?: string;
  artifact?: "spec" | "review" | "commit";
  status?: "ok" | "err";
}

export interface SwMissionRecord {
  /** The stop whose words the feed shows (core/sw-stop-id.ts). */
  swStopId?: string;
  /** True until the first read of this change has finished. */
  pending: boolean;
  summary: string;
  stage: SwStage | null;
  feed: { outcome: string; cards: SwFeedCard[]; sessionStartTimestamp?: string };
}

export type SwMissionContext = MissionContext & { record: SwMissionRecord };

function requirementIds(change: SwChangeDetail): string[] {
  const observed = Array.isArray(change.observed_impact) ? change.observed_impact : [];
  const all = [...observed, ...Object.keys(change.planned_impact ?? {})];
  return all.map((id) => text(id).split("/")[0]).filter((id) => id.startsWith("FR-"));
}

function commitArtifact(change: SwChangeDetail): ArtifactDescriptor | null {
  const delivery = change.delivery;
  if (delivery?.status !== "delivered") return null;
  const pr = Number.parseInt(text(delivery.pull_request), 10);
  return {
    kind: "commit",
    label: "Commit",
    state: "available",
    summary: [delivery.date && `Delivered on ${delivery.date.slice(0, 10)}`, Number.isFinite(pr) && `PR ${pr}`]
      .filter(Boolean)
      .join(", ") || "Delivered",
    receipt: null,
    detail: {
      type: "commit",
      commit: text(delivery.revision) || null,
      message: text(change.intent) || null,
      prNumber: Number.isFinite(pr) ? pr : null,
      // The existing link; anything but a web address is not offered as one.
      prUrl: /^https?:\/\//.test(text(delivery.pull_request_url)) ? text(delivery.pull_request_url) : null,
      merge: "merged",
    },
  };
}

/*
 * Whether the run's line says no more than the recorded stop does. Behind "; " the run may add the operator's cause,
 * which the last stop step shows; anything else there (records that could not be committed) is shown nowhere else.
 */
function repeatsStop(lastRun: string, change: SwChangeDetail): boolean {
  const reported = `The last run stopped: ${swCleanText(text(change.reason))}`;
  if (lastRun === reported) return true;
  if (!lastRun.startsWith(`${reported}; `)) return false;
  const rest = lastRun.slice(reported.length + 2);
  const recorded = change.steps?.filter((s) => s.step === "stop").at(-1)?.reason;
  return rest === "" || rest === swCleanText(text(recorded));
}

function closingCards(change: SwChangeDetail, commit: ArtifactDescriptor | null): SwFeedCard[] {
  const cards: SwFeedCard[] = [];
  const note = (kind: SwFeedCard["kind"], value: string): void => {
    cards.push({ kind, text: value, commands: [] });
  };
  const approval = swApprovalWait(change);
  if (approval) note("note", approval);
  const question = text(change.question?.question);
  // A stop that only needs resuming asks nothing: the operator's own stop, or a step that kept failing.
  const resumable = change.next_step === "stop" && change.question?.answer_kind === "resume";
  if (resumable) note("note", `Stopped: ${text(change.reason) || question}`);
  else if (question) note("user-input", `Open question: ${question}`);
  else if (change.next_step === "stop" && text(change.reason)) note("note", `Stopped: ${text(change.reason)}`);
  // The export names a confirmation only while it is still open; its answer is the recorded one to be confirmed.
  const confirm = change.confirmation;
  if (confirm) {
    const answer = text(confirm.answer);
    const proposal = typeof confirm.proposal === "string" ? confirm.proposal : JSON.stringify(confirm.proposal ?? null);
    const below = [proposal && proposal !== "null" ? `Proposed: ${proposal}` : "", answer ? `Recorded answer: ${answer}` : ""].filter(Boolean);
    if (text(confirm.question) || below.length) {
      cards.push({
        kind: "user-input",
        text: `To confirm: ${text(confirm.question) || "the recorded proposal"}`,
        commands: [],
        ...(below.length ? { explanation: below.join("\n\n") } : {}),
      });
    }
  }
  for (const gap of [change.unavailable, change.question?.unavailable, confirm?.unavailable]) {
    if (text(gap)) note("note", text(gap));
  }
  if (change.detail_diagnostics?.length) note("note", "Some records of this change could not be read.");
  if (commit) {
    cards.push({ kind: "delivery", text: commit.summary ?? "Delivered", commands: [], artifact: "commit" });
  }
  return cards;
}

function outcomeOf(change: SwChangeDetail): string {
  if (change.delivery?.status === "delivered") return "Completed run";
  if (change.next_step === "stop") return "Stopped";
  return change.run_active === false ? "Idle" : "In progress";
}

export function buildSwMissionContext(
  changeId: string,
  snapshot: SwChangeSnapshot,
  spec: { available: boolean; error?: string },
  lastRun: string | null = null,
): SwMissionContext {
  const change = snapshot.change;
  const base = { schemaVersion: 1 as const, scenario: "iterate" as const, missionTabVisible: true, runId: null, tests: null };
  const artifacts: ArtifactDescriptor[] = [];
  if (spec.available) {
    artifacts.push({
      kind: "spec",
      label: "Spec",
      state: "available",
      summary: text(change?.intent) || null,
      receipt: null,
      detail: { type: "document", documentId: SW_SPEC_DOCUMENT_ID, title: `${changeId}.md` },
    });
  }
  if (!spec.available && spec.error) {
    artifacts.push({ kind: "spec", label: "Spec", state: "unavailable", summary: spec.error, receipt: null, detail: null });
  }
  if (!change) {
    const reason = snapshot.error ? `Shipwright 2.0 status could not be read: ${snapshot.error}` : SW_READING;
    return {
      ...base,
      runLive: false,
      servesFrId: null,
      sourceRev: `sw:${changeId}:${reason}`,
      artifacts,
      record: {
        pending: !snapshot.error,
        summary: reason,
        stage: null,
        feed: { outcome: reason, cards: [] },
      },
    };
  }

  const reviews = swReviewRows(change.reviews ?? []);
  if (reviews.length) {
    const found = reviews.reduce((n, r) => n + (r.findingsCount ?? 0), 0);
    artifacts.push({
      kind: "review",
      label: "Review",
      state: "available",
      summary: `${reviews.length} ${reviews.length === 1 ? "review" : "reviews"}, ${found} ${found === 1 ? "finding" : "findings"}`,
      receipt: null,
      detail: { type: "reviews", rows: reviews },
    });
  }
  const commit = commitArtifact(change);
  if (commit) artifacts.push(commit);

  const cards = [...stepCards(change.steps ?? []), ...closingCards(change, commit)];
  const lastReview = [...cards].reverse().find((c) => c.kind === "review");
  if (lastReview && reviews.length) lastReview.artifact = "review";
  if (snapshot.error) cards.push({ kind: "note", text: `The last read failed: ${snapshot.error}`, commands: [] });
  // A recorded stop already names its reason above; the run that ended on it would name it again.
  if (lastRun && !(change.next_step === "stop" && repeatsStop(lastRun, change))) cards.push({ kind: "note", text: lastRun, commands: [] });
  const start = change.steps?.find((s) => s.time)?.time;

  const outcome = outcomeOf(change);
  return {
    ...base,
    runLive: outcome === "In progress",
    servesFrId: requirementIds(change)[0] ?? null,
    sourceRev: `sw:${changeId}:${change.steps?.length ?? 0}:${change.next_step ?? ""}:${outcome}:${lastRun ?? ""}`,
    artifacts,
    record: {
      pending: false,
      summary: text(change.intent) || changeId,
      stage: swStage(change),
      ...(change.next_step === "stop" && typeof change.stop_id === "string" ? { swStopId: change.stop_id } : {}),
      feed: { outcome, cards, ...(start ? { sessionStartTimestamp: start } : {}) },
    },
  };
}
