/*
 * core/action-start-text.ts - the unquoted start text of a launch, next to its
 * command string (FR-01.86, unit 3, E-4). The text is the substituter's own inner
 * string (`initialPromptText`), never parsed back out of a command; the chat sends
 * it as the first message of a new conversation.
 *
 * An action is "reproducible" in the chat only when its template, placeholders
 * removed, is the shape the chat reproduces: cd prefix, `claude`, the pre-bound
 * session id, the session name, the plugin dirs and exactly one prompt placeholder.
 * Any other template (literal flags, parameters or an autonomy flag outside the
 * prompt, a literal slash command) stays on the terminal.
 */
import { flattenDescription, initialPromptText, type SubstitutionContext } from "./actions-substitute.js";

/** What a launch branch tells the route about starting it in the chat; absent on a branch = terminal only. */
export interface ChatStartInfo {
  /** The command can be reproduced as a chat start. */
  reproducible: boolean;
  /** The unquoted text of the one positional prompt; absent when the command carries none (a resume, a plain task). */
  text?: string;
}

const TEMPLATE_SHAPE = /^\{cd\.prefix\}claude --session-id \{task\.uuid\} --name \{task\.session_name\} \{plugin\.dirs\} ?(\{task\.initial_prompt\}|\{task\.description\?\})$/;

const shapeOf = (template: string): RegExpExecArray | null => TEMPLATE_SHAPE.exec(template.trim().replace(/\s+/g, " "));

/** True when the template is the one shape the chat reproduces (the one predicate the launch route and the terminal prewarm share). */
export const templateIsChatReproducible = (template: string): boolean => shapeOf(template) !== null;

export function chatStartOfTemplate(template: string, ctx: SubstitutionContext): ChatStartInfo {
  const shape = shapeOf(template);
  if (!shape) return { reproducible: false };
  if (shape[1] === "{task.initial_prompt}") return { reproducible: true, text: initialPromptText(ctx) };
  const text = flattenDescription(ctx.task.description);
  return text === "" ? { reproducible: true } : { reproducible: true, text };
}

/** A slash command passed as the one positional (campaign, campaign step, master run, phase task). */
export const chatStartOfSlash = (slashCommand: string): ChatStartInfo => ({ reproducible: true, text: slashCommand });

/** A resume or the plain fallback: the chat resumes the session itself and sends nothing. */
export const CHAT_START_NOTHING: ChatStartInfo = { reproducible: true };
