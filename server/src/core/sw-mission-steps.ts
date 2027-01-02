/*
 * The steps of a Shipwright 2.0 change in the Mission view: which stage the
 * change is in, and one feed card per recorded step.
 */
import type { SwChangeDetail, SwStep } from "./sw-change-reader.js";
import type { SwFeedCard, SwStage } from "./sw-mission.js";
import { isDigest, text } from "./sw-review-rows.js";

/** The name of a step or verdict as the feed of a change writes it. */
export const words = (v: string): string => {
  const plain = v.replace(/[-_]+/g, " ").trim();
  return plain.charAt(0).toUpperCase() + plain.slice(1);
};

/*
 * Some sentences of `sw` are instructions for a terminal, which the operator of this page does not have. Where the
 * step (never the wording) tells what happened, the WebUI says it itself; the core's sentence is then not shown.
 */
export const swCouldNotRun = (step: string): string => `The step "${words(step)}" could not run.`;
/** What the WebUI says instead of the reason `sw` gives for this step; null: that reason is shown. */
export const swStepSaid = (step: unknown): string | null =>
  step === "sync" ? `The step "${words(step)}" brings the branch up to date with main.` : null;

const STAGES: Record<string, SwStage> = {
  start: "Analyze",
  plan: "Spec",
  clarify: "Spec",
  decide: "Spec",
  "review-plan": "Spec",
  "review-plan-cross": "Spec",
  "review-architecture": "Spec",
  "test-first": "Build",
  implement: "Build",
  fix: "Build",
  test: "Test",
  equivalence: "Test",
  check: "Test",
  "review-code": "Finalize",
  "review-cross": "Finalize",
  "review-doubt": "Finalize",
  "review-approval": "Finalize",
  finalize: "Finalize",
  sync: "Finalize",
  deliver: "Merge",
};

/** The next step says where the change stands; a stop says only that it waits, so the last step answers. */
export function swStage(change: SwChangeDetail): SwStage | null {
  if (change.delivery?.status === "delivered") return "Merge";
  const next = STAGES[text(change.next_step)];
  if (next) return next;
  for (const step of [...(change.steps ?? [])].reverse()) {
    const stage = STAGES[text(step.step)];
    if (stage) return stage;
  }
  return null;
}

function findingTexts(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [value];
  return list.map((f) => text(typeof f === "string" ? f : (f as { text?: unknown } | null)?.text)).filter(Boolean);
}

function stepCard(step: SwStep): SwFeedCard {
  const name = text(step.step);
  // A review records its verdict beside the plain result.
  const word = text(step.verdict) || text(step.result);
  const kind: SwFeedCard["kind"] = name.startsWith("review")
    ? "review"
    : name === "test" || name === "test-first"
      ? "test"
      : name === "start" || name === "plan" || name === "decide"
        ? "spec"
        : name === "implement" || name === "fix"
          ? "implement"
          : "note";
  const reason = text(step.reason);
  const why = [reason && (swStepSaid(name) ?? reason), ...findingTexts(step.finding), ...findingTexts(step.findings), text(step.model)].filter((v) => v && !isDigest(v));
  // A red first test is the expected result, so it carries no pass or fail mark.
  const status =
    kind === "test" && name === "test" ? (word === "verified" ? "ok" : word === "failed" ? "err" : undefined) : undefined;
  return {
    kind,
    text: word ? `${words(name)}: ${word}` : words(name),
    commands: [],
    ...(step.time ? { timestamp: step.time } : {}),
    ...(why.length ? { explanation: [...new Set(why)].join("\n\n") } : {}),
    ...(status ? { status } : {}),
  };
}

/** The same step with the same outcome right after itself is shown once, with its count. */
export function stepCards(steps: SwStep[]): SwFeedCard[] {
  const out: Array<SwFeedCard & { count: number; label: string }> = [];
  for (const step of steps) {
    const card = stepCard(step);
    const last = out.at(-1);
    if (last && last.label === card.text && last.explanation === card.explanation) {
      last.count += 1;
      last.text = `${last.label} (${last.count} times)`;
    } else out.push({ ...card, count: 1, label: card.text });
  }
  return out.map(({ count: _count, label: _label, ...card }) => card);
}
