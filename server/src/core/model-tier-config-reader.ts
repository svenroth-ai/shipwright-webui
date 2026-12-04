/*
 * Read-only reader for the framework-owned shipwright_model_config.json.
 *
 * The file is deliberately resolved from the main Git worktree so a linked
 * worktree cannot display a stale copy. Missing or malformed configuration is
 * fail-soft: every role inherits the invoking session's model, which matches
 * the framework resolver's default behavior.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { resolveConfigPath } from "./shipwright-config-path.js";

export const MODEL_TIER_ROLES = [
  "plan_review",
  "review",
  "finalization",
  "execution",
] as const;

export type ModelTierRole = (typeof MODEL_TIER_ROLES)[number];
export type ModelTier = "opus" | "sonnet" | "haiku" | "fable" | "inherit";
export type ModelTierSource = "project_config" | "unset";

export interface EffectiveModelTier {
  tier: ModelTier;
  source: ModelTierSource;
}

/**
 * shipwright#771 (iterate-2026-09-18-codex-review-tier-config) — the two
 * optional Codex-reviewer-identity keys. NOT part of the Claude
 * `MODEL_TIER_ROLES`/tier axis: a free-form Codex model slug, validated
 * shipwright-side by an unconditional syntactic allowlist
 * (`shared/scripts/lib/codex_review_transport.py`), never checked against
 * a closed tier enum here either. Read-only, same as the Claude tiers —
 * webui never writes `shipwright_model_config.json`.
 */
export const CODEX_REVIEWER_ROLES = ["codex_review", "codex_plan_review"] as const;
export type CodexReviewerRole = (typeof CODEX_REVIEWER_ROLES)[number];

export interface ModelTierConfigReadResult {
  tiers: Record<ModelTierRole, EffectiveModelTier>;
  /** Present only when at least one Codex-reviewer key is configured. */
  codex?: Partial<Record<CodexReviewerRole, string>>;
  /** A safe, operator-facing warning; it never contains raw config content. */
  warning?: "model_config_missing" | "model_config_unreadable" | "model_config_invalid";
}

const FILENAME = "shipwright_model_config.json";
const VALID_TIERS = new Set<ModelTier>(["opus", "sonnet", "haiku", "fable", "inherit"]);

function inheritedTiers(): Record<ModelTierRole, EffectiveModelTier> {
  return Object.fromEntries(
    MODEL_TIER_ROLES.map((role) => [role, { tier: "inherit", source: "unset" }]),
  ) as Record<ModelTierRole, EffectiveModelTier>;
}

export function resolveModelConfigRoot(projectPath: string): string | undefined {
  const {
    GIT_COMMON_DIR: _gitCommonDir,
    GIT_DIR: _gitDir,
    GIT_INDEX_FILE: _gitIndexFile,
    GIT_WORK_TREE: _gitWorkTree,
    ...gitEnvironment
  } = process.env;

  let worktrees: string;
  try {
    worktrees = execFileSync(
      "git",
      ["worktree", "list", "--porcelain"],
      {
        cwd: projectPath,
        encoding: "utf-8",
        env: gitEnvironment,
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
  } catch {
    // Non-Git projects keep the existing fail-soft project-root behavior.
    return projectPath;
  }

  try {
    const primaryWorktree = worktrees
      .split(/\r?\n/)
      .find((line) => line.startsWith("worktree "))
      ?.slice("worktree ".length);
    if (primaryWorktree && statSync(primaryWorktree).isDirectory() && existsSync(join(primaryWorktree, ".git"))) {
      return primaryWorktree;
    }
    // `git init --separate-git-dir` can report the metadata directory as the
    // primary worktree. Its original checkout is not discoverable from a linked
    // worktree, so returning the linked path would risk reading divergent config.
    return undefined;
  } catch {
    // Git identified a worktree layout but its primary checkout is unusable.
    // Do not fall back to a linked worktree's possibly divergent config.
    return undefined;
  }
}

export function readModelTierConfig(projectPath: string): ModelTierConfigReadResult {
  const tiers = inheritedTiers();
  const root = resolveModelConfigRoot(projectPath);
  if (!root) return { tiers, warning: "model_config_unreadable" };
  const path = resolveConfigPath(root, FILENAME);
  if (!existsSync(path)) return { tiers, warning: "model_config_missing" };

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    return { tiers, warning: "model_config_unreadable" };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { tiers, warning: "model_config_invalid" };
  }

  let invalidRoleValue = false;
  for (const role of MODEL_TIER_ROLES) {
    const candidate = (raw as Record<string, unknown>)[role];
    if (typeof candidate === "string" && VALID_TIERS.has(candidate as ModelTier)) {
      tiers[role] = { tier: candidate as ModelTier, source: "project_config" };
    } else if (candidate !== undefined) {
      invalidRoleValue = true;
    }
  }

  // shipwright#771 — same shape check as `lib.model_tier_config.load_model_config`
  // (non-empty string after trim); the syntactic slug allowlist is a
  // transport-time concern (`codex_review_transport.py`), not applied here.
  const codex: Partial<Record<CodexReviewerRole, string>> = {};
  let invalidCodexValue = false;
  for (const role of CODEX_REVIEWER_ROLES) {
    const candidate = (raw as Record<string, unknown>)[role];
    if (candidate === undefined) continue;
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      codex[role] = candidate.trim();
    } else {
      invalidCodexValue = true;
    }
  }
  const hasCodex = Object.keys(codex).length > 0;

  const warning =
    invalidRoleValue || invalidCodexValue ? "model_config_invalid" : undefined;
  return {
    tiers,
    ...(hasCodex ? { codex } : {}),
    ...(warning ? { warning } : {}),
  };
}
