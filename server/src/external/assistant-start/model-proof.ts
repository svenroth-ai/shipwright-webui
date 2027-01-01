import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { readSmallRegularFile } from "../../core/session-info/small-file.js";
import { readScreen } from "../assistant-answer/answer-screen.js";

export const BUDGET_MODELS = ["claude-sonnet-5-5"] as const;
const PROOF_TTL_MS = 45_000;
const WAIT_MS = 8_000;
type Mode = "start" | "resume";

export interface LaunchBudget {
  usd?: number | null;
  pause_at?: number;
  hard_stop_at?: number;
  launch_model?: string;
  learning_model?: string;
}

export interface ModelProof {
  model: string;
  sessionId: string;
  mode: Mode;
  issuedAt: number;
  promptSha256: string | null;
}

export function launchBudgetOf(assistant: unknown): LaunchBudget {
  return ((assistant as { budget?: LaunchBudget } | undefined)?.budget ?? {});
}

export function sameLaunchBudget(a: LaunchBudget, b: LaunchBudget): boolean {
  return (a.usd ?? null) === (b.usd ?? null) && a.learning_model === b.learning_model && a.launch_model === b.launch_model &&
    (a.usd == null || (a.pause_at ?? 0.85) === (b.pause_at ?? 0.85) &&
      (a.hard_stop_at ?? 0.95) === (b.hard_stop_at ?? 0.95));
}

export function checkModelProof(value: unknown, expected: { budget: LaunchBudget; sessionId: string; mode: Mode; now: number; stage: unknown; promptSha256: string | null; resolvedModel?: string; pricedModels?: readonly string[] }): ModelProof | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const { version, model, sessionId, mode, issuedAt, usd, pauseAt, hardStopAt, priceAsOf, stage } = value as Record<string, unknown>;
  const { budget, promptSha256 } = expected;
  if ((value as Record<string, unknown>).promptSha256 !== promptSha256) return null;
  if (version !== 1 || typeof model !== "string" || !(expected.pricedModels ?? BUDGET_MODELS).includes(model) || model !== (expected.resolvedModel ?? budget.launch_model) ||
      sessionId !== expected.sessionId || mode !== expected.mode || stage !== expected.stage || typeof issuedAt !== "number" || !Number.isSafeInteger(issuedAt) ||
      issuedAt > expected.now || expected.now - issuedAt > PROOF_TTL_MS || typeof budget.usd !== "number" || budget.usd <= 0 ||
      usd !== budget.usd || pauseAt !== (budget.pause_at ?? 0.85) || hardStopAt !== (budget.hard_stop_at ?? 0.95) ||
      typeof priceAsOf !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(priceAsOf)) return null;
  return { model, sessionId: expected.sessionId, mode: expected.mode, issuedAt, promptSha256 };
}

export function budgetReceiptPath(settings: string): string | null {
  if (!/^task-[a-f0-9]{32}-[a-f0-9]{16}\.json$/.test(path.basename(settings))) return null;
  return settings.slice(0, -".json".length) + ".model-proof.json";
}

async function absent(filename: string): Promise<boolean> {
  try {
    await lstat(filename);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
  }
}

async function checkReceipt(filename: string, plan: ModelProof, now: () => number, submittedAt?: number): Promise<"verified" | "pending" | "refused"> {
  if (now() < plan.issuedAt || now() - plan.issuedAt > PROOF_TTL_MS) return "refused";
  try {
    const st = await lstat(filename);
    if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || path.relative(filename, await realpath(filename)) !== "") return "refused";
    const raw = await readSmallRegularFile(filename, 1024);
    if (raw === null) return "refused";
    const receipt = JSON.parse(raw);
    if (receipt?.version !== 1 || receipt.model !== plan.model || receipt.sessionId !== plan.sessionId ||
        receipt.mode !== plan.mode || receipt.issuedAt !== plan.issuedAt || !Number.isSafeInteger(receipt.observedAt) ||
        receipt.observedAt < plan.issuedAt || receipt.observedAt > now()) return "refused";
    // A later native model change invalidates both previously issued receipts.
    if (!await absent(filename.replace(/\.(?:model-proof|prompt-accepted)\.json$/, ".model-changed"))) return "refused";
    if (submittedAt === undefined) return receipt.verified === true ? "verified" : "refused";
    if (receipt.observedAt < submittedAt || !plan.promptSha256 || receipt.promptSha256 !== plan.promptSha256) return "refused";
    return "verified";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError ? "pending" : "refused";
  }
}

export async function awaitModelProof(input: {
  proof: { filename: string; plan: ModelProof } | null;
  current: () => boolean;
  screen: () => string | null;
  now: () => number;
  waitMs?: number;
}): Promise<boolean> {
  const deadline = performance.now() + (input.waitMs ?? WAIT_MS);
  do {
    if (!input.current()) return false;
    const receipt = input.proof === null ? "verified" : await checkReceipt(input.proof.filename, input.proof.plan, input.now);
    if (receipt === "refused") return false;
    const screen = readScreen(input.screen(), receipt === "verified" && input.proof?.plan.mode === "resume");
    if (receipt === "verified" && screen.kind === "prompt" && screen.inputEmpty) return input.current();
    await delay(40);
  } while (performance.now() < deadline);
  return false;
}

/** A new, per-launch, positive-only receipt. Neither the startup proof nor PTY
 * drain establishes that UserPromptSubmit admitted the exact first prompt. */
export function promptAdmission(filename: string, plan: ModelProof, now: () => number, current: () => boolean, waitMs = WAIT_MS) {
  let submittedAt = Infinity;
  const accepted = filename.replace(/\.model-proof\.json$/, ".prompt-accepted.json");
  return {
    async ready(): Promise<boolean> {
      if (await checkReceipt(filename, plan, now) !== "verified") return false;
      if (!await absent(accepted)) return false;
      submittedAt = now();
      return true;
    },
    async admitted(): Promise<boolean> {
      const deadline = performance.now() + waitMs;
      do {
        if (!current()) return false;
        const result = await checkReceipt(accepted, plan, now, submittedAt);
        if (result !== "pending") return result === "verified" && current();
        await delay(40);
      } while (performance.now() < deadline);
      return false;
    },
  };
}
