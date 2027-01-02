/*
 * chatToolSummary — human one-liners for tool calls and the headline of an activity group
 * (FR-01.86, AC-2). Pure: items in, strings out; every table is covered by a test.
 */
import type { ChatItem } from "../../types/chatWire";

type Tool = Extract<ChatItem, { kind: "tool" }>;
export type Category = "read" | "edit" | "run" | "search" | "web" | "agent" | "plan" | "other";

interface ToolWords { category: Category; running: string; done: string; field: string; /** The status line's word: what Claude is doing right now, as an instruction ("Run npm test"). */ now: string }

const TOOLS: Record<string, ToolWords> = {
  Read: { category: "read", running: "Reading", done: "Read", field: "file_path", now: "Read" },
  NotebookRead: { category: "read", running: "Reading", done: "Read", field: "notebook_path", now: "Read" },
  Write: { category: "edit", running: "Writing", done: "Wrote", field: "file_path", now: "Write" },
  Edit: { category: "edit", running: "Editing", done: "Edited", field: "file_path", now: "Edit" },
  Delete: { category: "edit", running: "Deleting", done: "Deleted", field: "file_path", now: "Delete" }, // Codex names a deletion and a rename
  Rename: { category: "edit", running: "Renaming", done: "Renamed", field: "file_path", now: "Rename" },
  MultiEdit: { category: "edit", running: "Editing", done: "Edited", field: "file_path", now: "Edit" },
  NotebookEdit: { category: "edit", running: "Editing", done: "Edited", field: "notebook_path", now: "Edit" },
  Bash: { category: "run", running: "Running", done: "Ran", field: "command", now: "Run" },
  Grep: { category: "search", running: "Searching for", done: "Searched for", field: "pattern", now: "Search for" },
  Glob: { category: "search", running: "Looking for", done: "Looked for", field: "pattern", now: "Look for" },
  WebFetch: { category: "web", running: "Fetching", done: "Fetched", field: "url", now: "Fetch" },
  WebSearch: { category: "web", running: "Searching the web for", done: "Searched the web for", field: "query", now: "Search the web for" },
  Task: { category: "agent", running: "Running a sub-agent:", done: "Ran a sub-agent:", field: "description", now: "Run a sub-agent:" },
  Agent: { category: "agent", running: "Running a sub-agent:", done: "Ran a sub-agent:", field: "description", now: "Run a sub-agent:" },
  TodoWrite: { category: "plan", running: "Updating the task list", done: "Updated the task list", field: "", now: "Update the task list" },
};

const MAX_TARGET = 60;

function clip(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length <= MAX_TARGET ? one : `${one.slice(0, MAX_TARGET - 1)}...`;
}

/** The last path segment of a file path, either slash. */
function baseName(path: string): string {
  const parts = path.split("/").join("\\").split("\\");
  return parts[parts.length - 1] || path;
}

/** The input field that says what the tool was run on or read ("" for a tool this screen does not know). */
export function inputField(name: string): string {
  return TOOLS[name]?.field ?? "";
}

export function toolCategory(name: string): Category {
  return TOOLS[name]?.category ?? "other";
}

/** The status line's words for a running tool: "Run npm test", "Read chat.css", "Edit ChatFeed.tsx" (R-7). Same target rules as `toolLine`. */
export function liveToolLine(tool: Pick<Tool, "name" | "input" | "task">): string {
  const words = TOOLS[tool.name];
  if (!words) return `Use ${tool.name}`;
  const raw = tool.task?.description ? tool.task.description : words.field ? tool.input[words.field] : undefined;
  if (typeof raw !== "string" || raw === "") return tool.name === "WebSearch" ? "Search the web" : tool.name === "WebFetch" ? "Read source" : words.now;
  return `${words.now} ${words.category === "read" || words.category === "edit" ? baseName(raw) : clip(raw)}`;
}

/** "Reading app.ts" while it runs, "Read app.ts" when done, "Used Foo" for a tool this screen does not know. */
export function toolLine(tool: Pick<Tool, "name" | "input" | "status" | "task">): string {
  const words = TOOLS[tool.name];
  if (!words) return tool.status === "running" ? `Using ${tool.name}` : `Used ${tool.name}`;
  const verb = tool.status === "running" ? words.running : words.done;
  const raw = tool.task?.description ? tool.task.description : words.field ? tool.input[words.field] : undefined; // the CLI's own description of the task wins
  if (typeof raw !== "string" || raw === "") {
    if (tool.name === "WebSearch") return tool.status === "running" ? "Searching the web" : "Searched the web";
    if (tool.name === "WebFetch") return tool.status === "running" ? "Reading source" : "Read source";
    return verb;
  }
  const target = words.category === "read" || words.category === "edit" ? baseName(raw) : clip(raw);
  return `${verb} ${target}`;
}

const PLURAL: Record<Exclude<Category, "plan">, [string, string]> = {
  read: ["read 1 file", "read {n} files"],
  edit: ["edited 1 file", "edited {n} files"],
  run: ["ran 1 command", "ran {n} commands"],
  search: ["searched once", "searched {n} times"],
  web: ["made 1 web request", "made {n} web requests"],
  agent: ["ran 1 sub-agent", "ran {n} sub-agents"],
  other: ["used 1 other tool", "used {n} other tools"],
};
const ORDER: Category[] = ["read", "edit", "run", "search", "web", "agent", "plan", "other"];

export interface GroupInfo {
  headline: string;
  running: boolean;
  failed: boolean;
}

const capital = (s: string): string => (s === "" ? s : s[0]!.toUpperCase() + s.slice(1));

/** The headline of a group of activity items. While a step runs it names it; when done it counts. */
type Of<K extends ChatItem["kind"]> = Extract<ChatItem, { kind: K }>;

/** The one-line outcome of a decided request. */
export function decisionLine(item: Of<"permission"> | Of<"question"> | Of<"plan">): string {
  if (item.state === "expired") return "A request expired before it was answered";
  if (item.state === "withdrawn") return `${item.kind !== "plan" && item.client === "codex" ? "Codex" : "Claude"} withdrew this request`; // one line for a permission, a question and a plan (W-c)
  const known = item.kind === "permission" ? ["allowed", "denied"] : item.kind === "plan" ? ["approved", "rejected"] : ["answered"];
  if (!known.includes(item.state)) return "Closed"; // a state this build does not know never reads as denied
  if (item.kind === "permission") {
    const what = toolLine({ name: item.toolName, input: item.input, status: "done" });
    return item.state === "allowed" ? `Allowed: ${what}` : `Denied: ${what}`;
  }
  if (item.kind === "plan") return item.state === "approved" ? "Plan approved" : "Kept planning";
  const answers = Object.entries(item.answers ?? {}).map(([q, a]) => `${q} ${a}`);
  return answers.length > 0 ? `Answered: ${answers.join("; ")}` : "Question answered";
}

/** The counted parts of a group ("read 2 files", "updated the task list"), in the fixed order; one mapping for the live and the finished headline. */
function countParts(counts: Map<Category | "think", number>): string[] {
  return ORDER.flatMap((c) => {
    const n = counts.get(c) ?? 0;
    if (n === 0) return [];
    return [c === "plan" ? "updated the task list" : PLURAL[c][n === 1 ? 0 : 1].replace("{n}", String(n))];
  });
}

/** The tools whose running item is a card waiting for the user: they never make a group count as running (the card is its own row). */
export const CARD_TOOLS: ReadonlySet<string> = new Set(["AskUserQuestion", "ExitPlanMode"]);

export function groupInfo(items: ChatItem[], liveTurn: boolean): GroupInfo {
  let failed = false;
  let hidden = false; // a step runs: no headline names it (R-7). The status line names a foreground step, the strip an agent or a shell.
  const counts = new Map<Category | "think", number>();
  const decided: string[] = []; // each decided request is named in the headline, in the order it happened
  for (const i of items) {
    if (i.kind === "tool") {
      if (i.status === "error") failed = true;
      if (i.status === "running" && CARD_TOOLS.has(i.name)) continue; // a card waits for the user: not a step that runs
      if (i.status === "running" && liveTurn) { hidden = true; continue; } // not counted either: it is not done
      const c = toolCategory(i.name);
      counts.set(c, (counts.get(c) ?? 0) + 1);
    } else if (i.kind === "thinking") {
      if (!i.done && liveTurn) hidden = true; // the status line says Thinking
      else counts.set("think", 1);
    } else if (i.kind === "permission" || i.kind === "question" || i.kind === "plan") {
      if (i.state !== "pending") decided.push(decisionLine(i));
    }
  }
  if (liveTurn && hidden) {
    const done = countParts(counts);
    return { headline: done.length > 0 ? `${capital(done.join(", "))}...` : "Working...", running: true, failed };
  }
  const only = items.length === 1 ? items[0] : undefined; // one item: say what it is, not "1 decision"
  if (only && only.kind === "tool") return { headline: only.status === "error" ? `${toolLine(only)} (failed)` : toolLine(only), running: false, failed };
  if (only && (only.kind === "permission" || only.kind === "question" || only.kind === "plan")) return { headline: decisionLine(only), running: false, failed };
  const parts = countParts(counts);
  if (counts.has("think") && parts.length === 0) parts.push("thought it through");
  const tools = capital(parts.join(", "));
  const text = [...(tools !== "" ? [tools] : []), ...decided].join(" \u00b7 ") || "Activity"; // tools stay summarised, decisions are named
  return { headline: failed ? `${text} (a step failed)` : text, running: false, failed };
}
