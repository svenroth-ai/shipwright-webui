/*
 * turn-rules.ts — what a step's client is given and how what it reports is counted (FR-01.86, turn-runner.ts).
 */
import { NO_CWD_LOOKUP } from "../core/sw-python.js";
import { buildChatEnv, toSpawnEnv } from "./chat-env.js";
import type { TurnOutput, TurnUsage } from "./turn-wire.js";

/**
 * The core kills the step's runner at its own deadline, whose clock started before this one, and then learns only the
 * model the step started on. The step therefore ends this much earlier, so that its outcome arrives: ending a client
 * takes at most some 20 s (turn-process.ts gives up then, sooner where the margin is shorter), the outcome a further
 * second.
 */
export const DEADLINE_MARGIN_MS = 60_000;

/** When the server ends the step; a deadline too short for the margin is split in two. */
export const stepDeadlineMs = (coreDeadlineMs: number): number => coreDeadlineMs - Math.min(DEADLINE_MARGIN_MS, coreDeadlineMs / 2);

/** The first line a text gets when the client would read it as a command; the model sees this line and then the text. */
export const PLAIN_TEXT_MARK = "The following is plain text, not a slash command:";

/**
 * Built-in commands stay on whatever the flags say; they are read only at the very start of a message.
 */
export const plainText = (text: string): string => (/^\s*[/!#]/.test(text) ? `${PLAIN_TEXT_MARK}\n${text}` : text);

/** The child's environment: the chat's, without provider overrides, with what the core sets for its own turns, and nothing that runs on by itself. */
export function turnEnv(source: NodeJS.ProcessEnv, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env = toSpawnEnv(buildChatEnv(source));
  for (const key of Object.keys(env)) {
    if (/^(ANTHROPIC_|CLAUDE_CODE_USE_|SHIPWRIGHT_TURN_)/i.test(key)) delete env[key];
  }
  return {
    ...env,
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONIOENCODING: "utf-8",
    PYTHONUNBUFFERED: "1",
    GIT_TERMINAL_PROMPT: "0",
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
    CLAUDE_CODE_DISABLE_CRON: "1",
    CLAUDE_CODE_DISABLE_FILE_MENTIONS: "1",
    ...NO_CWD_LOOKUP,
    ...extra,
  };
}

const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const sum = (values: (number | null)[]): number | null =>
  values.length > 0 && values.every((n) => n !== null) ? (values as number[]).reduce((a, b) => a + b, 0) : null;

/** The core's counting, summed over the results: input includes both cache figures (sw_usage.py). */
export function usageOf(results: Record<string, unknown>[]): TurnUsage | null {
  if (results.length === 0) return null;
  const each = results.map((r) => (typeof r.usage === "object" && r.usage !== null ? r.usage : {}) as Record<string, unknown>);
  return {
    input: sum(each.map((u) => sum([u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens].map(count)))),
    cachedInput: sum(each.map((u) => count(u.cache_read_input_tokens))),
    output: sum(each.map((u) => count(u.output_tokens))),
  };
}

/** The author's own texts and tool names of one line of the client. */
export function outputs(item: Record<string, unknown>): TurnOutput[] {
  // A subagent's lines (parent_tool_use_id) are never the author's; the chat drops them too (chat-protocol.ts).
  if (item.type !== "assistant" || item.parent_tool_use_id) return [];
  const content = (item.message as { content?: unknown } | undefined)?.content;
  return (Array.isArray(content) ? content : []).flatMap((b: { type?: unknown; text?: unknown; name?: unknown } | null): TurnOutput[] => {
    if (b?.type === "text" && typeof b.text === "string" && b.text) return [{ kind: "text", text: b.text }];
    if (b?.type === "tool_use" && typeof b.name === "string" && b.name) return [{ kind: "tool", name: b.name }];
    return [];
  });
}
