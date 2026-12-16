/*
 * pty-host/protocol.ts — wire format between the server's host client and the
 * PTY host process. Newline-delimited JSON, one frame per line.
 *
 * Pure module: no I/O (only node:crypto for the token proof). It is copied verbatim into the host's
 * own runtime directory (host-runtime.ts), so it must stay dependency-free.
 */

import { createHmac } from "node:crypto";

/** Bumped on any incompatible frame change. A host of another version is never reused for NEW sessions. */
export const HOST_PROTOCOL_VERSION = 1;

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
}

export type ClientFrame =
  | { t: "hello"; token: string; protocol: number; keep?: boolean; nonce?: string }
  | SpawnFrame
  | { t: "write"; id: string; data: string }
  | { t: "resize"; id: string; cols: number; rows: number }
  | { t: "kill"; id: string; signal?: string }
  | { t: "pause"; id: string }
  | { t: "resume"; id: string }
  | { t: "list" };

export interface SessionInfo {
  id: string;
  pid: number;
  kind: SpawnKind;
  program: string;
  cwd: string;
  cols: number;
  rows: number;
}

export type HostFrame =
  | { t: "ready"; protocol: number; hostVersion: string; sessions: number; proof?: string }
  | { t: "spawned"; id: string; pid: number }
  | { t: "data"; id: string; data: string }
  | { t: "exit"; id: string; exitCode: number; signal?: number }
  | { t: "error"; id?: string; code: string; message: string }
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
      if (!isStr(raw.token) || !isInt(raw.protocol)) return null;
      if (raw.keep !== undefined && typeof raw.keep !== "boolean") return null;
      if (raw.nonce !== undefined && (!isStr(raw.nonce) || raw.nonce.length > 128)) return null;
      return {
        t: "hello", token: raw.token, protocol: raw.protocol,
        ...(raw.keep === true ? { keep: true } : {}),
        ...(isStr(raw.nonce) ? { nonce: raw.nonce } : {}),
      };
    case "spawn": {
      if (!isStr(raw.id) || (raw.kind !== "shell" && raw.kind !== "claude")) return null;
      if (!isStr(raw.program) || !isStr(raw.cwd) || !isStr(raw.name)) return null;
      if (!dimOk(raw.cols) || !dimOk(raw.rows)) return null;
      if (!Array.isArray(raw.args) || !raw.args.every(isStr)) return null;
      if (!isObj(raw.env) || !Object.values(raw.env).every(isStr)) return null;
      return {
        t: "spawn", id: raw.id, kind: raw.kind, program: raw.program,
        args: raw.args as string[], cwd: raw.cwd, cols: raw.cols, rows: raw.rows,
        name: raw.name, env: raw.env as Record<string, string>,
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
 * Proof that the peer knows the token, without sending it: HMAC-SHA256(token, "ready:" + nonce).
 * The client sends a fresh nonce in `hello`; the host answers with the proof in `ready`. A process
 * that merely squatted the endpoint name cannot produce it, so the client sends nothing else to it.
 */
export function readyProof(token: string, nonce: string): string {
  return createHmac("sha256", token).update(`ready:${nonce}`).digest("hex");
}
