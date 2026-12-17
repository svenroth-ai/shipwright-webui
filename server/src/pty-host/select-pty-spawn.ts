/*
 * pty-host/select-pty-spawn.ts — which pty spawn function the server uses, and the guard around it.
 *
 * Fallback contract: any failure to reach the host falls back to the in-process node-pty spawn function
 * (a missing host must never cost the user their terminal). The ONE exception is a task whose terminal may
 * still run in the host: there a second terminal is refused (`PtyStrandedError`, DO-NOT #5), in every
 * branch, also when hosting or keep mode has been switched off since.
 */
import { HOST_SPAWN_FAILED_EXIT } from "./host-client.js";
import { connectOrStartHost, inspectHost, type HostHandle, type HostLauncherOptions } from "./host-launcher.js";
import { hostPaths, hostPidAlive } from "./host-runtime.js";
import { HostedKeysStore } from "./hosted-keys-store.js";
import { StrandedGuard, type HostInspection } from "./stranded-guard.js";
import { PtyStrandedError } from "../terminal/pty-create-gate.js";
import type { PtyHandleApi, PtyManager, PtySpawnFn } from "../terminal/pty-manager.js";

export interface PtySpawnChoice {
  spawn: PtySpawnFn;
  hosted: boolean;
  /**
   * Shutdown path. A live host link is detached (the host decides what happens to its sessions,
   * see `keepSessions`); in-process ptys, whether chosen at boot or used after the host was lost,
   * are killed through `killInProcess`.
   */
  endSessions(killInProcess: () => void): void;
  /** Re-adopt the ptys a previous server left in the host; resolves to the task ids brought back. */
  adoptSessions(manager: Pick<PtyManager, "adopt">, isKnownTask?: (key: string) => boolean): Promise<string[]>;
  /**
   * Await before creating a terminal for a task that has none: takes a detached session over on demand, or
   * throws `PtyStrandedError` while one may still run in the host. A no-op for every other task.
   */
  ensureTerminalAllowed(taskId: string): Promise<void>;
}

/**
 * Host-backed spawn when enabled and reachable, otherwise the in-process one (never throws).
 * The choice is also re-made PER SPAWN: when the host link dies after boot, new terminals start
 * inside the server instead of failing, unless the task's terminal may still run in the host.
 */
export async function selectPtySpawn(o: HostLauncherOptions & {
  enabled: boolean;
  inProcess: () => Promise<PtySpawnFn>;
  /** Test seams. */
  connectHost?: (opts: HostLauncherOptions) => Promise<HostHandle>;
  inspectHost?: () => Promise<HostInspection>;
}): Promise<PtySpawnChoice> {
  const log = o.log ?? ((m: string) => console.warn(m));
  const inProcess = await o.inProcess();
  const paths = hostPaths(o.dataDir);
  const keep = o.keepSessions === true;
  const store = new HostedKeysStore(paths.root, log);
  let host: HostHandle | null = null;
  let manager: Pick<PtyManager, "adopt"> | null = null;
  // Task keys whose pty lives in the host (kept sessions): once the link is gone they may still run there.
  const hostedKeys = new Map<string, PtyHandleApi>(); // key -> the CURRENT pty of that task
  const exited = new WeakSet<PtyHandleApi>();

  const guard = new StrandedGuard({
    inspect: o.inspectHost ?? (() => inspectHost(o.dataDir)),
    pidAlive: () => hostPidAlive(paths.infoFile),
    release: (k) => {
      // A key this server still holds on a LIVE link stays; with the link gone, "confirmed gone" must free it for good.
      if (hostedKeys.has(k) && !host?.isDead()) return;
      hostedKeys.delete(k);
      store.release(k);
    },
    adopt: async (key, sessions) => {
      const info = sessions.find((s) => s.key === key && s.kind !== "claude");
      if (!info || !host || host.isDead() || !manager) return false;
      const got = await host.adoptOne(info);
      if (got === "refused" || got === "timeout") return false;
      // A task that meanwhile got a pty must keep it: never kill the held session here (it stays owned by this link).
      if (manager.adopt(key, got, info) === null) return false;
      track(key, got);
      return true;
    },
    log,
  });

  const file = store.load();
  const hostLeft = hostPidAlive(paths.infoFile);
  if (file.state === "ok") guard.strand(file.keys);
  else if (hostLeft) guard.strandAll(); // no trustworthy inventory but a host process is alive: refuse every keyed terminal

  const refuse = (key: string | undefined): void => {
    if (key && guard.isStranded(key)) throw new PtyStrandedError(key);
  };

  function track(key: string | undefined, pty: PtyHandleApi): void {
    if (!keep || !key || !host) return;
    const h = host;
    const prev = hostedKeys.get(key);
    hostedKeys.set(key, pty);
    pty.onExit((e) => {
      exited.add(pty);
      if (hostedKeys.get(key) !== pty) return; // only the current pty of a task may touch its key (kill, respawn, old one exits late)
      const linkLost = e.exitCode === HOST_SPAWN_FAILED_EXIT && h.isDead(); // -1 on a live link = the host refused this spawn
      if (linkLost) return; // it may live on in the host
      if (e.exitCode === HOST_SPAWN_FAILED_EXIT) {
        // A refused spawn (for example key_busy) leaves the earlier pty of the task in force; without one the key stays
        // reserved and stranded until the host's own list says whether a session of it exists.
        if (prev !== undefined && !exited.has(prev)) hostedKeys.set(key, prev);
        else { hostedKeys.delete(key); guard.strand([key]); }
        return;
      }
      hostedKeys.delete(key);
      store.release(key);
    });
  }

  const guarded = (inner: PtySpawnFn): PtySpawnFn => (shell, args, opts) => {
    refuse(opts.key);
    return inner(shell, args, opts);
  };

  const ensureTerminalAllowed = (taskId: string): Promise<void> => {
    // The link dropped while this server held the key: it may live on in the host, so check it NOW (not on the second open).
    if (host?.isDead() && hostedKeys.has(taskId)) guard.strand([taskId]);
    return guard.ensureAllowed(taskId);
  };

  if (o.enabled) {
    try {
      const h = await (o.connectHost ?? connectOrStartHost)({ ...o, log });
      host = h;
      let fellBack = false;
      const spawn: PtySpawnFn = (shell, args, opts) => {
        refuse(opts.key);
        if (h.isDead() && opts.key && hostedKeys.has(opts.key)) {
          // A detached session of this task may still run in the host: a second Claude beside it is worse than a refusal.
          guard.strand([opts.key]);
          throw new PtyStrandedError(opts.key);
        }
        if (h.isDead()) {
          if (!fellBack) log("[pty-host] host link is gone: new terminals start inside the server");
          fellBack = true;
          return inProcess(shell, args, opts);
        }
        try {
          if (keep && opts.key) store.reserve(opts.key); // write-ahead: a crash must not leave a running session unrecorded
          const pty = h.spawn(shell, args, opts);
          track(opts.key, pty);
          return pty;
        } catch (err) {
          // The link died between the isDead() check and the call: still do not cost the user the terminal.
          if (keep && opts.key && !hostedKeys.has(opts.key)) store.release(opts.key);
          if (!fellBack) log(`[pty-host] host spawn failed (${(err as Error).message}): new terminals start inside the server`);
          fellBack = true;
          return inProcess(shell, args, opts);
        }
      };
      let ended = false;
      return {
        spawn,
        hosted: true,
        ensureTerminalAllowed,
        endSessions: (kill) => {
          if (ended) return; // shutdown() and the process 'exit' handler both call this; the second call must not undo "detach"
          ended = true;
          // Same teardown as in-process (closing marker, finalize, scrollback; HostLink.close() then delivers the
          // proxy exits so PtyManager's onExit side effects run too) unless sessions are kept.
          if (!keep || fellBack || h.isDead()) kill();
          h.detach();
        },
        adoptSessions: async (m, isKnownTask) => {
          manager = m; // also without keep: the on-demand takeover of a leftover session needs the table
          if (!keep) return []; // boot adoption belongs to keep mode (a non-keeping server would just kill them at shutdown)
          const adopted: string[] = [];
          for (const { info, pty } of await h.adoptDetached()) {
            // A task that already has a pty (or a program that is no longer allowed) must not get a second one.
            // A key no task owns (deleted meanwhile) gets no table entry either.
            if ((isKnownTask?.(info.key) ?? true) && m.adopt(info.key, pty, info) !== null) { adopted.push(info.key); track(info.key, pty); }
            else pty.kill();
          }
          if (adopted.length > 0) log(`[pty-host] re-adopted ${adopted.length} session(s) from the previous server`);
          await reconcile(h, store, guard, hostedKeys);
          return adopted;
        },
      };
    } catch (err) {
      log(`[pty-host] unavailable, using in-process ptys: ${(err as Error).message}`);
    }
  }
  return {
    spawn: guarded(inProcess), hosted: false, ensureTerminalAllowed, endSessions: (kill) => kill(), adoptSessions: async () => [],
  };
}

/**
 * After boot adoption: the host's own list is the truth. Every keyed session it still holds that this server
 * does not hold is stranded (another server owns it, it is an assistant's claude, adoption timed out); a key
 * in the file that the host no longer holds is gone. An unanswered list decides nothing.
 */
async function reconcile(h: HostHandle, store: HostedKeysStore, guard: StrandedGuard, hostedKeys: Map<string, PtyHandleApi>): Promise<void> {
  const items = await h.listSessions();
  if (items === null) return; // silent host: the file's keys stay stranded
  const held = new Set(items.filter((s) => s.key !== "").map((s) => s.key));
  store.replaceAll([...held, ...hostedKeys.keys()]);
  guard.clear();
  guard.strand([...held].filter((k) => !hostedKeys.has(k)));
}
