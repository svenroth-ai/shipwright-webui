/*
 * turn-wire.ts — the contract of the Shipwright 2.0 turn port (FR-01.86): one JSON object per line between the core
 * and the runner program (turn-runner-main.mjs), and the check of what comes in. The request reaches the client's
 * argument list, so nothing in it may read as a flag.
 *
 *   in   {"type":"request","client":"claude","folder","session":uuid|null,"prompt","model",
 *         "permissions":{"tools","allowed":[],"denied":[]},"deadline_seconds","env":{"SW_…"}}
 *        {"type":"input","id","payload":"<message text>"}    {"type":"stop"}; the end of standard input is a stop
 *   out  {"type":"started","session"}    {"type":"taken","id"}
 *        {"type":"outcome","ok","subtype","failure","session","usage":{"input","cached_input","output"}|null,
 *         "declined":[],"not_taken":[],"may_still_run"?}
 *
 * The runner program exits 0 (ok), 1 (not ok; ended or never started) or 3 (may_still_run: the end of the step is not
 * confirmed). No outcome line, or any other exit code, is to be read like 3. No second author starts in that working
 * copy then.
 *
 * The prompt and every input reach the client as plain text, never as a command. The server sets SW_AUTHOR_CHANGE.
 */
export interface PermissionSet {
  tools: string;
  allowed: readonly string[];
  denied: readonly string[];
}

export interface TurnRequest {
  client: "claude";
  folder: string;
  /** null: a new conversation. */
  session: string | null;
  prompt: string;
  model: string;
  permissions: PermissionSet;
  deadlineMs: number;
  /** The core's own variables for the step; only `SW_…` names pass. */
  env: Record<string, string>;
}

export interface TurnUsage { input: number | null; cachedInput: number | null; output: number | null }

export interface TurnOutcome {
  ok: boolean;
  /** The client's last result subtype; null when the step produced none. */
  subtype: string | null;
  sessionId: string | null;
  /** Summed over every result of the step. */
  usage: TurnUsage | null;
  /** Why the step is not ok. */
  failure: string | null;
  /** Ids of inputs the client never started on. */
  notTaken: string[];
  /** Tool requests the client put to us, all declined. */
  declined: string[];
  /** The end of the client is not confirmed. */
  mayStillRun?: boolean;
}

export function outcomeLine(o: TurnOutcome): Record<string, unknown> {
  return {
    type: "outcome", ok: o.ok, subtype: o.subtype, failure: o.failure, session: o.sessionId,
    usage: o.usage && { input: o.usage.input, cached_input: o.usage.cachedInput, output: o.usage.output },
    declined: o.declined, not_taken: o.notTaken, ...(o.mayStillRun ? { may_still_run: true } : {}),
  };
}

const MAX_PROMPT_CHARS = 1_000_000;
const MAX_DEADLINE_SECONDS = 24 * 60 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._[\]-]*$/;
const TOOLS = /^[A-Za-z][A-Za-z0-9_]*(,[A-Za-z][A-Za-z0-9_]*)*$/;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const rules = (v: unknown): string[] | null =>
  Array.isArray(v) && v.every((r) => typeof r === "string" && r !== "" && !r.startsWith("-")) ? (v as string[]) : null;

/** The request line as a checked request, or why it is refused. */
export function parseTurnRequest(body: unknown): TurnRequest | string {
  if (!isObj(body) || body.type !== "request") return "not a request";
  const { client, folder, session = null, prompt, model, permissions, deadline_seconds: seconds, env = {} } = body;
  if (client !== "claude") return "only the client claude is run";
  if (typeof folder !== "string" || !folder) return "folder is missing";
  if (session !== null && (typeof session !== "string" || !UUID.test(session))) return "session is not a session id";
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT_CHARS) return "prompt is missing or too long";
  if (typeof model !== "string" || !MODEL.test(model)) return "model is missing or not a model name";
  if (!isObj(permissions) || typeof permissions.tools !== "string" || !TOOLS.test(permissions.tools)) return "permissions.tools is not a tool list";
  const allowed = rules(permissions.allowed);
  const denied = rules(permissions.denied);
  if (!allowed?.length || !denied?.length) return "permissions.allowed and permissions.denied must be lists of rules";
  if (typeof seconds !== "number" || !(seconds > 0) || seconds > MAX_DEADLINE_SECONDS) return "deadline_seconds is missing or out of range";
  if (!isObj(env) || !Object.entries(env).every(([k, v]) => /^SW_[A-Z0-9_]+$/.test(k) && typeof v === "string")) return "env may only name SW_ variables";
  return {
    client, folder, session, prompt, model, deadlineMs: seconds * 1000,
    permissions: { tools: permissions.tools, allowed, denied }, env: env as Record<string, string>,
  };
}
