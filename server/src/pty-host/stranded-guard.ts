/*
 * pty-host/stranded-guard.ts — refuse a second terminal beside one that may still run in the PTY host.
 *
 * A key is STRANDED when its terminal may live in the host but this server holds no pty for it: the host
 * was unreachable at boot, the session was not taken over, another server owns it, or the link was lost.
 * `ensureAllowed` is the single-flight gate awaited before every terminal creation: it re-inspects the host
 * (the endpoint is authoritative, a pid is only a secondary signal), clears keys that are confirmed gone,
 * takes a detached session over on demand, and otherwise throws `PtyStrandedError`. It never kills a session.
 */
import { PtyStrandedError } from "../terminal/pty-create-gate.js";
import type { SessionInfo } from "./protocol.js";

/** What the host looks like right now. `unresolved` (timeout, auth trouble, indeterminate) is never treated as gone. */
export type HostInspection = { status: "gone" } | { status: "unresolved" } | { status: "alive"; sessions: SessionInfo[] };

export interface StrandedGuardDeps {
  inspect(): Promise<HostInspection>;
  /** Secondary signal: is the host process from host.json alive (false when there is no host.json). */
  pidAlive(): boolean;
  /** Take a detached session of this key over; true when this server now holds it. Never throws. */
  adopt?(key: string, sessions: SessionInfo[]): Promise<boolean>;
  /** Keys that are confirmed gone or taken over (drop them from the on-disk list). */
  release?(key: string): void;
  log?: (m: string) => void;
}

/** How long a terminal open waits for the host check; a slower answer counts as "unresolved" (still refused, never killed). */
export const ENSURE_BUDGET_MS = 2500;

export class StrandedGuard {
  private readonly keys = new Set<string>();
  /** Unknown inventory (no or unreadable keys file, host alive but unreachable): every key is refused. */
  private wildcard = false;
  private readonly inflight = new Map<string, Promise<void>>();

  constructor(private readonly d: StrandedGuardDeps) {}

  get size(): number {
    return this.wildcard ? Infinity : this.keys.size;
  }

  isStranded(key: string): boolean {
    return key !== "" && (this.wildcard || this.keys.has(key));
  }

  strand(keys: Iterable<string>): void {
    for (const k of keys) if (k !== "") this.keys.add(k);
  }

  strandAll(): void {
    this.wildcard = true;
  }

  clear(): void {
    this.keys.clear();
    this.wildcard = false;
  }

  /** Await before creating a terminal for `key` (no pty exists for it). Throws PtyStrandedError while it may still run. */
  async ensureAllowed(key: string, budgetMs = ENSURE_BUDGET_MS): Promise<void> {
    if (!this.isStranded(key)) return;
    let p = this.inflight.get(key);
    if (!p) {
      p = this.resolve(key).catch((e: unknown) => this.d.log?.(`[pty-host] stranded check failed: ${(e as Error).message}`)).finally(() => this.inflight.delete(key));
      this.inflight.set(key, p);
    }
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([p, new Promise<void>((r) => { timer = setTimeout(r, budgetMs); timer.unref?.(); })]);
    clearTimeout(timer);
    if (this.isStranded(key)) throw new PtyStrandedError(key);
  }

  private async resolve(key: string): Promise<void> {
    // Only keys stranded BEFORE the host list was requested may be judged by it (a later one is not in a stale list).
    const before = new Set(this.keys);
    const r = await this.d.inspect();
    if (r.status === "unresolved" && !this.d.pidAlive()) {
      this.clearGone(before);
      return;
    }
    if (r.status === "gone") return this.clearGone(before);
    if (r.status !== "alive") return;
    // An authenticated list: the exact set of keys the host still holds (wildcard becomes precise).
    const held = new Set(r.sessions.filter((s) => s.key !== "").map((s) => s.key));
    if (this.wildcard) { this.wildcard = false; this.strand(held); }
    for (const k of [...this.keys]) if (before.has(k) && !held.has(k)) { this.keys.delete(k); this.d.release?.(k); }
    if (this.keys.has(key) && (await this.d.adopt?.(key, r.sessions)) === true) this.keys.delete(key);
  }

  private clearGone(before: Set<string>): void {
    for (const k of [...this.keys]) if (before.has(k)) { this.keys.delete(k); this.d.release?.(k); }
    this.wildcard = false; // the host is gone: no unknown inventory remains
  }
}
