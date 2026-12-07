/*
 * targets.ts — the campaign or triage card a work start points at (FR-01.82).
 *
 * Campaign: it must exist in the project, be draft or active, and have no
 * running loop. It is held under the campaign lock the campaigns page uses and set
 * active before the session starts; a failed start takes that back.
 *
 * Triage card (kind `fix`): it must still be open, have no open task, and, when
 * it concerns a pull request or an unknown GitHub source, have been approved in
 * the Inbox (nobody's name is stored with the card, so any pull request counts
 * as someone else's). It is marked promoted only after the session started.
 */
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import { readLoopAttachments } from "../../core/campaign-loop-state.js";
import { parseFrontmatter } from "../../core/campaign-parse.js";
import { isWithin, resolveCampaignsDir } from "../../core/campaign-paths.js";
import { pickLifecycle, readStatusJson } from "../../core/campaign-status-json.js";
import { setCampaignStatus } from "../../core/campaign-write.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { resolveTriagePath } from "../../core/triage-paths.js";
import { findItemById, readAllItems } from "../../core/triage-store.js";

export interface HeldCampaign {
  /** Sets the campaign active; call right before the spawn. */
  activate(): void;
  /** Takes back this hold's own activation. */
  revert(): void;
  release(): Promise<void>;
}

export type CampaignLock = (campaignDir: string) => Promise<() => Promise<void>>;

function lifecycle(campaignDir: string) {
  const md = path.join(campaignDir, "campaign.md");
  return pickLifecycle(readStatusJson(campaignDir), parseFrontmatter(readFileSync(md, "utf-8")));
}

/** null: the campaign cannot be started now. */
export async function holdCampaign(projectRoot: string, slug: string, lock: CampaignLock, now: number): Promise<HeldCampaign | null> {
  const resolved = resolveCampaignsDir({ path: projectRoot });
  if (!resolved.ok || !resolved.existed) return null;
  let dir: string;
  try {
    dir = realpathSync.native(path.join(resolved.absolute, slug));
    // The folder's own name, byte for byte: Windows also finds it as 'Demo' or 'demo.', which no running loop is listed under.
    if (path.basename(dir) !== slug || !isWithin(realpathSync.native(resolved.absolute), dir) || !statSync(dir).isDirectory()) return null;
  } catch {
    return null;
  }
  if (!existsSync(path.join(dir, "campaign.md"))) return null;
  let release: () => Promise<void>;
  try {
    release = await lock(dir);
  } catch {
    return null;
  }
  const drop = () => release().catch((err: unknown) => console.warn(`[assistant-work] campaign lock not released: ${(err as Error).message}`));
  let before: ReturnType<typeof lifecycle>;
  try {
    before = lifecycle(dir);
    if ((before !== "draft" && before !== "active") || readLoopAttachments(resolved.projectRoot, now).has(slug)) {
      await drop();
      return null;
    }
  } catch {
    await drop();
    return null;
  }
  let activated = false;
  return {
    activate: () => {
      if (before === "active") return;
      // Marked first: a write that fails half-way is taken back too.
      activated = true;
      setCampaignStatus(dir, "active");
    },
    revert: () => {
      if (!activated) return;
      activated = false;
      try {
        setCampaignStatus(dir, "draft");
      } catch (err) {
        console.warn(`[assistant-work] campaign '${slug}' stays active: ${(err as Error).message}`);
      }
    },
    release: drop,
  };
}

const PR_KEY = /^gh-pr[-:]/;
const PR_URL = /\/pull\/\d/;
const OWN_GITHUB_KEYS = ["gh-security:", "gh-secrets:", "gh-ci:", "gh-prompt:"];

/** A card an assistant may never act on without the operator. */
export function cardNeedsOperator(card: { source?: string; dedupKey?: string | null; title?: string; detail?: string }): boolean {
  const key = card.dedupKey ?? "";
  if (PR_KEY.test(key) || PR_URL.test(`${card.title ?? ""} ${card.detail ?? ""}`)) return true;
  if (card.source !== "github" && !key.startsWith("gh-")) return false;
  return !OWN_GITHUB_KEYS.some((prefix) => key.startsWith(prefix));
}

export function openTaskFor(tasks: ExternalTask[], triageId: string): ExternalTask | undefined {
  return tasks.find((t) => t.state !== "done" && (t.fixNowForTriageId === triageId || t.promotedFromTriageId === triageId));
}

/** null when the card may be fixed now, else why not. */
export function cardProblem(projectRoot: string, triageId: string, inInbox: boolean, tasks: ExternalTask[]): string | null {
  const resolved = resolveTriagePath({ path: projectRoot });
  if (!resolved.ok) return "the triage list cannot be read";
  const card = findItemById(readAllItems(resolved.absolute), triageId);
  if (card === undefined) return "no such card";
  if (card.status !== "triage") return `the card is ${card.status}`;
  if (openTaskFor(tasks, triageId) !== undefined) return "an open task already works on the card";
  // Also a finished one: its promotion may have failed, and the card must not be picked up twice.
  if (tasks.some((t) => t.assistantWork?.triageId === triageId)) return "a work session already took up the card";
  return !inInbox && cardNeedsOperator(card) ? "the card waits for the operator" : null;
}
