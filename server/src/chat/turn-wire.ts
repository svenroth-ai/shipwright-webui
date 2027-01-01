/*
 * turn-wire.ts — the contract of the Shipwright 2.0 turn port (FR-01.86): one JSON object per line between the core
 * and the runner program (turn-runner-main.mjs), and the check of what comes in. The request reaches the client's
 * argument list, so nothing in it may read as a flag.
 *
 *   in   {"type":"request","client":"claude","folder","session":uuid|null,"prompt","model"?,
 *         "permissions":{"tools","allowed":[],"denied":[]},"deadline_seconds","env":{"SW_…"},"message_ids":[]}
 *        {"type":"input","id","payload":"<message text>"}    {"type":"stop"}; the end of standard input is a stop
 *   out  {"type":"started","session","model"?}    {"type":"taken","id"}
 *        {"type":"output","kind":"text","text"}    {"type":"output","kind":"tool","name"}
 *        {"type":"outcome","ok","subtype","failure","session","usage":{"input","cached_input","output"}|null,
 *         "declined":[],"not_taken":[],"may_still_run"?,"models"?:[]}
 *
 * `models` names every model the main session ran, for a core that lists `runner-outcome-models`. For a core that
 * also lists `runner-model-lines` the runner program writes {"type":"model","model"} after `started` as soon as a
 * further model runs; any other core takes no such line. (Server to runner program: {"type":"model","models","line"}.)
 *
 * ok true goes with subtype "success" and failure null; ok false with a failure text and any other subtype. No line
 * is longer than 1 MiB. `taken` and `not_taken` name ids of `message_ids` only. Of `env` only SW_RUNNER_FINALIZE is
 * handed to the client; the server sets SW_AUTHOR_CHANGE from the grant.
 *
 * The runner program exits 0 (ok), 1 (not ok; ended or never started) or 3 (may_still_run: the end of the step is not
 * confirmed). No outcome line, or any other exit code, is to be read like 3. No second author starts in that working
 * copy then.
 *
 * The prompt and every input reach the client as plain text, never as a command.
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
  /** Absent: no model argument, the client's own default. */
  model?: string;
  permissions: PermissionSet;
  deadlineMs: number;
  /** The core's variables for the step; of the request's only SW_RUNNER_FINALIZE is kept. */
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
  /** Every model the main session ran, the reported one first; only for a core that takes the list. */
  models?: string[];
}

export type TurnOutput = { kind: "text"; text: string } | { kind: "tool"; name: string };

/** The one variable of the request's `env` the client is given. */
const FINALIZE = "SW_RUNNER_FINALIZE";
/** Bounds that keep every line under the core's 1 MiB, JSON escapes included; the core keeps 4 KiB of a text. */
const MAX_TEXT_CHARS = 64 * 1024;
const MAX_WHY_CHARS = 2_000;
const MAX_NAME_CHARS = 200;
const MAX_DECLINED = 100;

export const outputLine = (o: TurnOutput): Record<string, unknown> =>
  o.kind === "text"
    ? { type: "output", kind: "text", text: o.text.slice(0, MAX_TEXT_CHARS) }
    : { type: "output", kind: "tool", name: o.name.slice(0, MAX_NAME_CHARS) };

export function outcomeLine(o: TurnOutcome): Record<string, unknown> {
  return {
    // A step that is not ok must not read as a success, whatever the client's own result said.
    type: "outcome", ok: o.ok, subtype: o.ok || o.subtype !== "success" ? o.subtype : null,
    failure: o.ok ? null : (o.failure || "the step failed").slice(0, MAX_WHY_CHARS), session: o.sessionId,
    usage: o.usage && { input: o.usage.input, cached_input: o.usage.cachedInput, output: o.usage.output },
    declined: o.declined.slice(0, MAX_DECLINED).map((n) => n.slice(0, MAX_NAME_CHARS)), not_taken: o.notTaken, ...(o.mayStillRun ? { may_still_run: true } : {}),
    ...(o.models ? { models: o.models } : {}),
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
  if (model !== undefined && (typeof model !== "string" || !MODEL.test(model))) return "model is not a model name";
  if (!isObj(permissions) || typeof permissions.tools !== "string" || !TOOLS.test(permissions.tools)) return "permissions.tools is not a tool list";
  const allowed = rules(permissions.allowed);
  const denied = rules(permissions.denied);
  if (!allowed?.length || !denied?.length) return "permissions.allowed and permissions.denied must be lists of rules";
  if (typeof seconds !== "number" || !(seconds > 0) || seconds > MAX_DEADLINE_SECONDS) return "deadline_seconds is missing or out of range";
  if (!isObj(env) || !Object.entries(env).every(([k, v]) => /^SW_[A-Z0-9_]+$/.test(k) && typeof v === "string")) return "env may only name SW_ variables";
  return {
    client, folder, session, prompt, model, deadlineMs: seconds * 1000,
    permissions: { tools: permissions.tools, allowed, denied },
    env: typeof env[FINALIZE] === "string" ? { [FINALIZE]: env[FINALIZE] } : {},
  };
}
