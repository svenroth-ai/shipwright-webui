// Mirrors Leadwright lib/learning-proposal.ts and the client label reader.
export const LEARNING_KEY_PREFIX = "learning.";
export const DEFAULT_LEARNING_IMPORTANCE = 3;

export interface LearningLabel {
  scope: "lead" | "all" | "context";
  context?: {contextId: string; revision: number};
  importance: number;
  pinned: boolean;
  replaces: string | undefined;
  /** The rule: the line after the label. */
  rule: string;
}

export type ParsedLearningLine = { ok: true; label: LearningLabel; labelled: boolean } | { ok: false; problem: string };

const LABEL_START_RE = /^learning \(/i;
const LABEL_RE = /^learning \(([^()]*)\):[ \t]+(\S.*)$/i;
// leadwright WEBUI_DECISION_KEY_RE, applied to the encoded key (lib/decision-key-form.ts)
const KEY_FORM_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

export const normalizeDecisionKey = (key: string): string => key.trim().toLowerCase();

export function isLearningKey(normalizedKey: string): boolean {
  return normalizedKey.startsWith(LEARNING_KEY_PREFIX) && normalizedKey.length > LEARNING_KEY_PREFIX.length;
}

function keyFormOk(normalizedKey: string): boolean {
  try {
    return KEY_FORM_RE.test(encodeURIComponent(normalizedKey));
  } catch {
    return false;
  }
}

/** Reads the label of a (possibly operator-edited) line. */
export function parseLearningLabel(line: string): ParsedLearningLine {
  const text = line.trim();
  if (!LABEL_START_RE.test(text)) return { ok: true, labelled: false, label: { scope: "lead", importance: DEFAULT_LEARNING_IMPORTANCE, pinned: false, replaces: undefined, rule: text } };
  const m = LABEL_RE.exec(text);
  if (m === null) return { ok: false, problem: "the line starts with 'Learning (' but the label is not closed by '):' followed by the rule" };
  const parts = m[1].split(",").map((p) => p.trim().toLowerCase().replace(/\s+/g, " "));
  const reach = parts.shift();
  const target = /^context ([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})@([1-9][0-9]{0,14})$/.exec(reach ?? "");
  if (reach !== "this lead" && reach !== "all leads" && !target) return { ok: false, problem: "the label must start with 'this lead' or 'all leads'" };
  const label: LearningLabel = { scope: reach === "all leads" ? "all" : "lead", importance: DEFAULT_LEARNING_IMPORTANCE, pinned: false, replaces: undefined, rule: m[2].trim() };
  const seen = new Set<string>();
  for (const part of parts) {
    const name = part.split(" ")[0];
    if (seen.has(name)) return { ok: false, problem: `the label names '${name}' twice` };
    seen.add(name);
    let v: RegExpExecArray | null;
    if ((v = /^importance ([1-5])$/.exec(part))) label.importance = Number(v[1]);
    else if (part === "pinned") label.pinned = true;
    else if ((v = /^replaces (\S+)$/.exec(part)) && isLearningKey(v[1]) && keyFormOk(v[1])) label.replaces = v[1];
    else return { ok: false, problem: "the label holds a part other than 'importance 1' to 'importance 5', 'pinned' or 'replaces learning.<key>'" };
  }
  if (target) {
    if (label.replaces) return {ok:false,problem:"A context learning cannot replace a personal or shared rule."};
    label.scope = "context";
    label.context = {contextId:target[1],revision:Number(target[2])};
  }
  return { ok: true, labelled: true, label };
}

/** Same full Unicode-code-point boundary as Leadwright formatLearningsLine. */
export function learningConfirmationProblem(line: string, note: string | null, key: string, id: string): "line_learning_label_invalid" | "line_learning_too_long" | undefined {
  const parsed = parseLearningLabel(line);
  if (!parsed.ok) return "line_learning_label_invalid";
  const { label } = parsed;
  const text = note === null ? label.rule : `${label.rule} (operator's note: ${note})`;
  const tags = `importance=${label.importance}${label.pinned ? " pinned" : ""} source=operator scope=${label.scope}`;
  const formatted = `- 2000-01-01 [${tags}]: ${text} → decision_log.md ${id} (${normalizeDecisionKey(key)})`;
  if ([...formatted].length > 600) return "line_learning_too_long";
  return undefined;
}
