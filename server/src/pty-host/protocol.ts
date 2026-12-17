/*
 * pty-host/protocol.ts — wire format between the server's host client and the
 * PTY host process. Newline-delimited JSON, one frame per line.
 *
 * Pure module: no I/O (only node:crypto for the token proof). It is copied verbatim into the host's
 * own runtime directory (host-runtime.ts), so it must stay dependency-free.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The protocol this build speaks. 4 differs from 3 ONLY in how a host answers a hello it cannot serve
 * (`protocol_mismatch` instead of `auth_failed`); every frame is the same.
 */
export const HOST_PROTOCOL_VERSION = 4;

/**
 * Every protocol a host serves and a server may speak, newest first. A host answers a hello with the
 * version the client offered, so a server of the previous build still works against a newer host and a new
 * server keeps using an older host (its running sessions are never stranded by an update).
 * RULE: a frame change must keep every listed version working, or drop the old one from this list on purpose.
 * The handshake (`hello`, `challenge`, `auth`, `ready`) is frozen: pinned by host-protocol-compat.test.ts.
 */
export const SUPPORTED_PROTOCOLS: readonly number[] = [4, 3];

/** A frame longer than this is a protocol violation (a pty chunk is far below it). */
export const MAX_FRAME_BYTES = 4 * 1024 * 1024;

export type SpawnKind = "shell" | "claude";

export interface SpawnFrame {
  t: "spawn";
  id: string;
  kind: SpawnKind;
  program: string;
  args: string[];
  cwd: string;
  cols: number;
  rows: number;
  name: string;
  env: Record<string, string>;
  /** Stable owner key (the webui task id); lets a later server find and re-adopt the session. "" = none. */
  key: string;
}

export type ClientFrame =
  | { t: "hello"; protocol: number; nonce: string; keep?: boolean }
  | { t: "auth"; mac: string }
  | SpawnFrame
  | { t: "write"; id: string; data: string }
  | { t: "resize"; id: string; cols: number; rows: number }
  | { t: "kill"; id: string; signal?: string }
  | { t: "pause"; id: string }
  | { t: "resume"; id: string }
  /** Take over a DETACHED session (re-adoption after a server restart). */
  | { t: "attach"; id: string; cols: number; rows: number }
  | { t: "list" };

export interface SessionInfo {
  id: string;
  pid: number;
  kind: SpawnKind;
  program: string;
  cwd: string;
  cols: number;
  rows: number;
  key: string;
  /** Only in a `sessions` answer: a live server currently owns the session, so it is not adoptable. */
  owned?: boolean;
}

export type HostFrame =
  | { t: "challenge"; nonce: string; proof: string }
  | { t: "ready"; protocol: number; hostVersion: string; sessions: number }
  | { t: "spawned"; id: string; pid: number }
  | { t: "data"; id: string; data: string }
  | { t: "exit"; id: string; exitCode: number; signal?: number }
  | { t: "error"; id?: string; code: string; message: string; hostProtocol?: number }
  | { t: "attached"; info: SessionInfo }
  | { t: "sessions"; items: SessionInfo[] };

const isStr = (v: unknown): v is string => typeof v === "string";
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Dimension sanity: pty dimensions are small positive integers. */
const dimOk = (v: unknown): v is number => isInt(v) && v >= 1 && v <= 1000;

/** Validate one decoded client frame. Returns null for anything malformed (never throws). */
export function validateClientFrame(raw: unknown): ClientFrame | null {
  if (!isObj(raw) || !isStr(raw.t)) return null;
  switch (raw.t) {
    case "hello":
      if (!isInt(raw.protocol) || !isStr(raw.nonce) || raw.nonce.length < 8 || raw.nonce.length > 128) return null;
      if (raw.keep !== undefined && typeof raw.keep !== "boolean") return null;
      return { t: "hello", protocol: raw.protocol, nonce: raw.nonce, ...(raw.keep === true ? { keep: true } : {}) };
    case "auth":
      if (!isStr(raw.mac) || raw.mac.length > 128) return null;
      return { t: "auth", mac: raw.mac };
    case "spawn": {
      if (!isStr(raw.id) || (raw.kind !== "shell" && raw.kind !== "claude")) return null;
      if (!isStr(raw.program) || !isStr(raw.cwd) || !isStr(raw.name)) return null;
      if (!dimOk(raw.cols) || !dimOk(raw.rows)) return null;
      if (!Array.isArray(raw.args) || !raw.args.every(isStr)) return null;
      if (!isObj(raw.env) || !Object.values(raw.env).every(isStr)) return null;
      if (raw.key !== undefined && (!isStr(raw.key) || raw.key.length > 256)) return null;
      return {
        t: "spawn", id: raw.id, kind: raw.kind, program: raw.program,
        args: raw.args as string[], cwd: raw.cwd, cols: raw.cols, rows: raw.rows,
        name: raw.name, env: raw.env as Record<string, string>, key: isStr(raw.key) ? raw.key : "",
      };
    }
    case "write":
      return isStr(raw.id) && isStr(raw.data) ? { t: "write", id: raw.id, data: raw.data } : null;
    case "resize":
      return isStr(raw.id) && dimOk(raw.cols) && dimOk(raw.rows)
        ? { t: "resize", id: raw.id, cols: raw.cols, rows: raw.rows }
        : null;
    case "kill":
      return isStr(raw.id) && (raw.signal === undefined || isStr(raw.signal))
        ? { t: "kill", id: raw.id, ...(isStr(raw.signal) ? { signal: raw.signal } : {}) }
        : null;
    case "pause":
    case "resume":
      return isStr(raw.id) ? { t: raw.t, id: raw.id } : null;
    case "attach":
      return isStr(raw.id) && dimOk(raw.cols) && dimOk(raw.rows)
        ? { t: "attach", id: raw.id, cols: raw.cols, rows: raw.rows }
        : null;
    case "list":
      return { t: "list" };
    default:
      return null;
  }
}

export function encodeFrame(frame: ClientFrame | HostFrame): string {
  return JSON.stringify(frame) + "\n";
}

/**
 * Incremental line splitter. Feed it chunks; it returns the complete lines and
 * keeps the remainder. Reports `overflow` once a single line exceeds
 * MAX_FRAME_BYTES so the caller can drop the connection instead of buffering
 * without bound.
 */
export class LineSplitter {
  private rest = "";
  overflow = false;

  /** Scans only the NEW chunk for newlines, so a large frame arriving in small pieces stays linear. */
  push(chunk: string): string[] {
    const out: string[] = [];
    let start = 0;
    for (;;) {
      const i = chunk.indexOf("\n", start);
      if (i < 0) break;
      const line = this.rest + chunk.slice(start, i);
      this.rest = "";
      start = i + 1;
      if (line.length > MAX_FRAME_BYTES) {
        this.overflow = true;
        return [];
      }
      if (line.length > 0) out.push(line);
    }
    this.rest += chunk.slice(start);
    if (this.rest.length > MAX_FRAME_BYTES) {
      this.overflow = true;
      this.rest = "";
      return [];
    }
    return out;
  }
}

/** JSON.parse that returns undefined instead of throwing. */
export function tryParse(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

/**
 * Mutual challenge-response; the token itself NEVER goes on the wire (a process that merely squatted
 * the endpoint name must learn nothing). client -> hello{nonce_c}; host -> challenge{nonce_h,
 * proof = HMAC(token, "host:" + nonce_c)}; the client verifies it, then client -> auth{mac =
 * HMAC(token, "client:" + nonce_c + ":" + nonce_h)}; host -> ready. Only after `ready` does the
 * client send anything else (spawn frames carry the server's environment).
 */
export function hostProof(token: string, clientNonce: string): string {
  return createHmac("sha256", token).update(`host:${clientNonce}`).digest("hex");
}

export function clientMac(token: string, clientNonce: string, hostNonce: string): string {
  return createHmac("sha256", token).update(`client:${clientNonce}:${hostNonce}`).digest("hex");
}

/** Constant-time string equality for the MACs above. */
export function macEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
