/*
 * sw-turn-grants.ts — the secret of one `sw loop` for the turn port (chat/turn-routes.ts). Made when the server
 * starts a loop, handed over in that loop's environment only (never an argument, never a log line), bound to the
 * change and its working copy, and over once the run has written its exit record. Held in memory as a hash: after
 * a server restart a loop that outlived it is refused.
 *
 * On unless the server runs with SHIPWRIGHT_SW_TURN_RUNNER=0 (exactly "0").
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SW_TURN_SETTING = "SHIPWRIGHT_SW_TURN_RUNNER";
/** The one reading of the setting: only "0" switches the turn port off. */
export const swTurnRunnerOn = (env: NodeJS.ProcessEnv = process.env): boolean => env[SW_TURN_SETTING] !== "0";
/** The variables of the loop's environment. */
export const SW_TURN_ENV = {
  runner: "SHIPWRIGHT_TURN_RUNNER",
  url: "SHIPWRIGHT_TURN_URL",
  change: "SHIPWRIGHT_TURN_CHANGE",
  secret: "SHIPWRIGHT_TURN_SECRET",
} as const;

const RUNNER_MAIN = fileURLToPath(new URL("../chat/turn-runner-main.mjs", import.meta.url));
/** Kept by sw-runner.ts; written when the loop ended. */
const EXIT_RECORD = "exit.json";

export interface SwTurnGrant {
  changeId: string;
  /** The chat task id of the change. */
  taskId: string;
  worktree: string;
  /** The folder of this run. */
  folder: string;
}

const digest = (secret: string): Buffer => createHash("sha256").update(secret, "utf8").digest();

export function sameFolder(a: string, b: string): boolean {
  try {
    const norm = (p: string): string => (process.platform === "win32" ? realpathSync.native(p).toLowerCase() : realpathSync.native(p));
    return norm(a) === norm(b);
  } catch {
    return false;
  }
}

/** Where a loop on this machine reaches the server that bound `host`. */
export function loopbackUrl(host: string, port: number): string {
  const any = ["0.0.0.0", "::", "true", "localhost"].includes(host);
  const name = any ? "127.0.0.1" : host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `http://${name}:${port}`;
}

export class SwTurnGrants {
  private url: string | null = null;
  private readonly grants = new Set<SwTurnGrant & { hash: Buffer }>();

  /** The server is up and serves the turn routes. */
  configure(url: string): void {
    this.url = url;
  }

  /** The environment for one new loop, or null while the setting is off. `folder` is its run folder, `<data>/sw-runs/<project>/<change>/<stamp>`. */
  forRun(changeId: string, worktree: string, folder: string, env: NodeJS.ProcessEnv = process.env): Record<string, string> | null {
    if (this.url === null || !swTurnRunnerOn(env)) return null;
    const projectId = path.basename(path.dirname(path.dirname(folder)));
    const secret = randomBytes(32).toString("base64url");
    this.grants.add({ changeId, taskId: `sw:${projectId}:${changeId}`, worktree, folder, hash: digest(secret) });
    return {
      [SW_TURN_ENV.runner]: JSON.stringify([process.execPath, RUNNER_MAIN]),
      [SW_TURN_ENV.url]: this.url,
      [SW_TURN_ENV.change]: changeId,
      [SW_TURN_ENV.secret]: secret,
    };
  }

  /** The grant of this secret for this change; null for a missing, wrong, ended or other change's secret. */
  verify(changeId: string, secret: string | undefined): SwTurnGrant | null {
    const presented = digest(secret ?? "");
    let found: SwTurnGrant | null = null;
    for (const g of this.grants) {
      if (existsSync(path.join(g.folder, EXIT_RECORD))) this.grants.delete(g);
      else if (timingSafeEqual(presented, g.hash) && g.changeId === changeId) found = g;
    }
    return found;
  }

  /** Whether the run of this grant has not ended. */
  alive(grant: SwTurnGrant): boolean {
    return this.grants.has(grant as SwTurnGrant & { hash: Buffer }) && !existsSync(path.join(grant.folder, EXIT_RECORD));
  }

  /** A loop that did not start. */
  revoke(folder: string): void {
    for (const g of this.grants) if (g.folder === folder) this.grants.delete(g);
  }
}

export const swTurnGrants = new SwTurnGrants();
