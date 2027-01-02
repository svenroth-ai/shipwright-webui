/*
 * turn-model-watch.ts — holds a step to the model it reported (FR-01.86, turn-runner.ts). The core records that one
 * name and bars it from reviewing the change, so a step whose client then runs another model must not count.
 *
 * Read at three places, by structure only: every later start line, every assistant line of the main session (a
 * subagent's carries `parent_tool_use_id`), and a result's model usage. The usage also lists auxiliary and subagent
 * models; the main session's entry is the one whose four token counters equal the result's own `usage`, which counts
 * the main session alone. Where no entry equals it (two models in one turn), the reported model must at least appear.
 *
 * A second model ends the step, unless the core that reads the outcome takes it at once (`runner-model-lines`) and in
 * the outcome (`runner-outcome-models`): only then is a model that works also recorded if the core is killed before an
 * outcome. No page can switch the model of a running step (chat-manager.ts); what changes it is the client itself.
 */
import { coreModelName } from "./turn-model.js";

type Line = Record<string, unknown>;

/** The client's own mark on an assistant line it wrote itself (an API error): no model ran. */
const SYNTHETIC = "<synthetic>";
const NO_MODEL = "The CLI's init message does not have the expected shape (model, permissionMode, session_id).";
const COUNTERS = [
  ["input_tokens", "inputTokens"],
  ["output_tokens", "outputTokens"],
  ["cache_read_input_tokens", "cacheReadInputTokens"],
  ["cache_creation_input_tokens", "cacheCreationInputTokens"],
] as const;

/** For comparing only: a model of no known family may carry the context-size suffix or a date in one place and not in another. */
const bare = (name: string | undefined) => name?.replace(/\[1m\]$/, "").replace(/-\d{8}$/, "");
const same = (a: string | undefined, b: string) => bare(a) === bare(b);

const record = (v: unknown): Line => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Line) : {});

/** The other model a result's usage names for the main session, or null. */
function otherInUsage(result: Line, reported: string): string | null {
  const usage = record(result.usage);
  if (COUNTERS.every(([own]) => !usage[own])) return null; // nothing was run: a local command
  const since = record(result.model_usage_since_last_result);
  const entries = Object.entries(Object.keys(since).length > 0 ? since : record(result.modelUsage)).map(([id, v]) => ({ id, ...record(v) }) as Line);
  const main = entries.filter((e) => COUNTERS.every(([own, theirs]) => e[theirs] === usage[own]));
  const pool = main.length > 0 ? main : entries;
  const names = (e: Line) => [coreModelName(e.id), coreModelName(e.canonicalModel)];
  if (pool.length === 0 || pool.some((e) => names(e).some((name) => same(name, reported)))) return null;
  const busiest = pool.reduce((a, b) => (Number(b.outputTokens) > Number(a.outputTokens) ? b : a));
  return names(busiest)[0] ?? null;
}

/** What the core that reads the step's lines takes (core/sw-capabilities.ts). */
export interface ModelCapabilities {
  /** `models` in the outcome line. */
  outcomeModels: boolean;
  /** A `model` line at any time before it. */
  modelLines: boolean;
}

export const NO_MODEL_CAPABILITIES: ModelCapabilities = { outcomeModels: false, modelLines: false };

export interface ModelWatch {
  /** Feed it every line of one step, in order; a sentence back means the step fails with it. */
  (item: Line): string | null;
  /**
   * What this step's read answered; replaces what was known before, and is not called where the read fails. A second
   * model seen while nothing was known has already ended the step.
   */
  answer(core: ModelCapabilities): void;
  /**
   * The reported model first, then the others in order of first appearance; undefined: the core takes no list.
   * With a second model and nothing known (no answer yet, or the read failed) they are named: a core that takes no
   * list ignores the field.
   */
  models(): string[] | undefined;
}

/**
 * `core` null: unknown. `onSecond` is told the models each time a further one ran, unless the core takes no
 * list; `line` says that the core also takes each at once.
 */
export function modelWatch(core: ModelCapabilities | null = NO_MODEL_CAPABILITIES, onSecond?: (models: string[], line: boolean) => void): ModelWatch {
  let reported: string | null = null;
  const others: string[] = [];
  const tolerated = () => core?.outcomeModels === true && core.modelLines;
  const check = (name: string) => {
    if (same(name, reported as string)) return null;
    if (!others.some((other) => same(other, name))) {
      others.push(name);
      if (core === null || core.outcomeModels) onSecond?.([reported as string, ...others], tolerated());
    }
    return tolerated() ? null : `The step's client reported the model ${reported} and then ran ${name}, so the step is stopped.`;
  };
  const watch = (item: Line): string | null => {
    if (item.type === "system" && item.subtype === "init") {
      const name = coreModelName(item.model);
      if (!name) return NO_MODEL;
      if (reported !== null) return check(name);
      reported = name;
      return null;
    }
    if (reported === null) return null;
    if (item.type === "assistant" && !item.parent_tool_use_id) {
      const model = record(item.message).model;
      const name = model === SYNTHETIC ? undefined : coreModelName(model);
      return name ? check(name) : null;
    }
    if (item.type === "result") {
      const other = otherInUsage(item, reported);
      return other ? check(other) : null;
    }
    return null;
  };
  return Object.assign(watch, {
    answer: (read: ModelCapabilities) => void (core = read),
    models: () => (reported !== null && (core === null ? others.length > 0 : core.outcomeModels) ? [reported, ...others] : undefined),
  });
}
