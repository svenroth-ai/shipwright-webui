/*
 * triage-origin-async.ts — NON-BLOCKING twin of `loadDeliveredOrigin`.
 * iterate-2026-12-02-board-task-state-search-triage-perf.
 *
 * Why: `triage-origin.ts` shells out with `spawnSync` (3 git processes per
 * call). The board read polls every 30 s PER registered project, and a single
 * git process costs ~0.4 s on a loaded Windows box — so each poll cycle froze
 * Node's one event loop for several seconds, stalling Kanban, terminals and
 * every other request, not just the Triage page. This module does the same
 * work with `execFile` (off-thread), in ONE git process for the upstream
 * ref + its SHA plus one concurrent `rev-list`, and adds two guards:
 *   - singleflight per project root: concurrent reads share one probe;
 *   - a short TTL memo of the whole result (origin data only moves when a
 *     background fetch lands, which is itself rate-limited to once a minute).
 * Failure semantics are unchanged: any git problem degrades to local-only.
 *
 * The sync functions in `triage-origin.ts` stay as the tested reference
 * implementation; only the board read path moved here.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { parseRawLines } from "./triage-store.js";
import { scheduleFetch, type DeliveredOrigin } from "./triage-origin.js";

const execFileAsync = promisify(execFile);

const TRIAGE_REL_PATH = ".shipwright/triage.jsonl";
const GIT_TIMEOUT_MS = 5_000;
/** Memo lifetime of a whole probe result. Short: a moved HEAD shows next poll. */
export const ORIGIN_MEMO_TTL_MS = 10_000;
const SAFE_REF = /^[A-Za-z0-9._/-]+$/;

const DISABLED: DeliveredOrigin = { originRawLines: null, originAvailable: false, localBehind: null };

function gitEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "echo",
    GIT_SSH_COMMAND: "ssh -oBatchMode=yes -oStrictHostKeyChecking=accept-new",
    GCM_INTERACTIVE: "never",
  };
}

async function git(projectRoot: string, args: string[]): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", projectRoot, ...args], {
      encoding: "utf-8",
      timeout: GIT_TIMEOUT_MS,
      windowsHide: true,
      env: gitEnv(),
      maxBuffer: 64 * 1024 * 1024,
    });
    return stdout;
  } catch {
    return null;
  }
}

interface Memo {
  at: number;
  value: DeliveredOrigin;
}
const memo = new Map<string, Memo>();
const inflight = new Map<string, Promise<DeliveredOrigin>>();
/** upstream SHA → parsed origin snapshot (re-`git show` only when the ref moves). */
const snapshotCache = new Map<string, { ref: string; sha: string; rawLines: Record<string, unknown>[] }>();

/** Test-only — drop every cache so a test sees a fresh probe. */
export function _resetOriginAsyncState_TEST_ONLY(): void {
  memo.clear();
  inflight.clear();
  snapshotCache.clear();
}

async function probe(projectRoot: string): Promise<DeliveredOrigin> {
  // ONE process: the SHA of @{u}, then (after --symbolic-full-name) its full ref name.
  const head = await git(projectRoot, ["rev-parse", "@{u}", "--symbolic-full-name", "@{u}"]);
  if (!head) return DISABLED;
  const [shaLine, refLine] = head.trim().split(/\r?\n/);
  const sha = shaLine?.trim();
  const ref = refLine?.trim();
  const m = ref?.match(/^refs\/remotes\/([^/]+)\/(.+)$/);
  if (!sha || !ref || !m) return DISABLED;
  const [, remote, branch] = m;
  if (!SAFE_REF.test(ref) || !SAFE_REF.test(remote) || !SAFE_REF.test(branch)) return DISABLED;

  scheduleFetch(projectRoot, { ref, remote, branch });

  const key = projectRoot; // one entry per project: a ref/sha change replaces it (no growth)
  const cached = snapshotCache.get(key);
  const cacheHit = cached !== undefined && cached.ref === ref && cached.sha === sha;
  const [blob, behindOut] = await Promise.all([
    cacheHit
      ? Promise.resolve(undefined)
      : git(projectRoot, ["show", `${sha}:${TRIAGE_REL_PATH}`]),
    git(projectRoot, ["rev-list", "--left-right", "--count", "HEAD...@{u}"]),
  ]);
  let rawLines: Record<string, unknown>[];
  if (blob === undefined && cached) {
    rawLines = cached.rawLines;
  } else if (blob === null) {
    // `git show` failed: the path is genuinely absent at that ref (→ empty, still
    // "available") OR git itself failed (timeout/spawn). Only the first is cacheable —
    // caching a failure as "empty" would resurrect dismissed/promoted ghosts until the
    // upstream moves. ls-tree answers cleanly: exit 0 + empty = absent; null = failure.
    const tree = await git(projectRoot, ["ls-tree", "--name-only", sha, "--", TRIAGE_REL_PATH]);
    // failure, OR the file exists but its content could not be read → degrade, cache nothing
    if (tree === null || tree.trim() !== "") return DISABLED;
    rawLines = [];
    snapshotCache.set(key, { ref, sha, rawLines });
  } else {
    rawLines = parseRawLines(blob ?? "");
    snapshotCache.set(key, { ref, sha, rawLines });
  }
  const bm = behindOut?.trim().match(/^(\d+)\s+(\d+)$/);
  return { originRawLines: rawLines, originAvailable: true, localBehind: bm ? Number(bm[2]) : null };
}

/**
 * Async, singleflight, memoized `loadDeliveredOrigin`. `enabled === false`
 * short-circuits to the local-only degrade exactly like the sync version.
 */
export async function loadDeliveredOriginAsync(
  projectRoot: string,
  opts: { enabled: boolean },
): Promise<DeliveredOrigin> {
  if (!opts.enabled) return DISABLED;
  const hit = memo.get(projectRoot);
  if (hit && Date.now() - hit.at < ORIGIN_MEMO_TTL_MS) return hit.value;
  const running = inflight.get(projectRoot);
  if (running) return running;
  const p = probe(projectRoot)
    .then((value) => {
      memo.set(projectRoot, { at: Date.now(), value });
      return value;
    })
    .catch(() => DISABLED)
    .finally(() => inflight.delete(projectRoot));
  inflight.set(projectRoot, p);
  return p;
}
