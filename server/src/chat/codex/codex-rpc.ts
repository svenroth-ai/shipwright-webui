/*
 * codex-rpc.ts — the lines of `codex app-server` (FR-01.86): JSON-RPC over stdio, without the `jsonrpc` member.
 */
export type RpcId = string | number;
export type Json = Record<string, unknown>;

export type RpcMessage =
  | { kind: "response"; id: RpcId; result?: Json; error?: { code?: number; message: string } }
  | { kind: "request"; id: RpcId; method: string; params: Json }
  | { kind: "notification"; method: string; params: Json }
  /** A line that is not the protocol. */
  | { kind: "broken"; sample: string };

export const isObject = (x: unknown): x is Json => typeof x === "object" && x !== null && !Array.isArray(x);
export const text = (x: unknown): string | null => (typeof x === "string" ? x : null);

export function parseRpcLine(line: string): RpcMessage {
  const broken: RpcMessage = { kind: "broken", sample: line.slice(0, 200) };
  let m: unknown;
  try {
    m = JSON.parse(line);
  } catch {
    return broken;
  }
  if (!isObject(m)) return broken;
  const id = typeof m.id === "string" || typeof m.id === "number" ? m.id : undefined;
  const params = isObject(m.params) ? m.params : {};
  if (typeof m.method === "string") return id === undefined ? { kind: "notification", method: m.method, params } : { kind: "request", id, method: m.method, params };
  if (id === undefined) return broken;
  if (isObject(m.error)) return { kind: "response", id, error: { message: text(m.error.message) ?? "unknown error", ...(typeof m.error.code === "number" ? { code: m.error.code } : {}) } };
  return isObject(m.result) ? { kind: "response", id, result: m.result } : broken;
}

const line = (o: Json): string => `${JSON.stringify(o)}\n`;
export const rpcRequest = (id: RpcId, method: string, params: Json): string => line({ id, method, params });
export const rpcNotify = (method: string): string => line({ method });
export const rpcResult = (id: RpcId, result: Json): string => line({ id, result });
export const rpcError = (id: RpcId, message: string): string => line({ id, error: { code: -32601, message } });

/** Asked on the thread and again on every turn, so the user's config can never loosen it: Codex asks before it acts. */
export const APPROVAL_DEFAULTS = { approvalPolicy: "untrusted", approvalsReviewer: "user" } as const;
export const THREAD_SANDBOX = "read-only";
export const TURN_SANDBOX = { type: "readOnly" } as const;

/** Where the thread's answer is looser than what was asked, or null. */
export function loosened(result: Json): string | null {
  if (result.approvalPolicy !== APPROVAL_DEFAULTS.approvalPolicy) return "approval policy";
  if (result.approvalsReviewer !== APPROVAL_DEFAULTS.approvalsReviewer) return "approvals reviewer";
  const sandbox = isObject(result.sandbox) ? result.sandbox : {};
  const network = sandbox.networkAccess; // only `false` or absent passes
  return sandbox.type === TURN_SANDBOX.type && (network === undefined || network === false) ? null : "sandbox";
}

export const initializeLines = (id: RpcId): [string, string] => [
  rpcRequest(id, "initialize", { clientInfo: { name: "shipwright-webui", title: null, version: "1" }, capabilities: { experimentalApi: false, requestAttestation: false } }),
  rpcNotify("initialized"),
];
