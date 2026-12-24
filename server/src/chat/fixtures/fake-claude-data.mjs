// The fixed data of the stand-in CLI (fake-claude.mjs): the command list and the status lines of `publish`; and `watchQuit`.
import { rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// A title with "[remote-quit]" ends the process by itself (exit 0) once the file <home>/.claude/fake-claude-quit-<session> appears
// (isolated browser stack only; the file is removed, so the next process of the session waits for a new one).
export function watchQuit(title, sessionId) {
  if (process.env.SHIPWRIGHT_E2E_ISOLATED !== "1" || !title.includes("[remote-quit]")) return;
  const quit = join(homedir(), ".claude", `fake-claude-quit-${sessionId}`);
  setInterval(() => {
    try { rmSync(quit); } catch { return; } // not asked yet
    process.exit(0);
  }, 200).unref();
}

// What `initialize` answers (unit 3b, E-16). Descriptions are plain text; the account data a real answer carries is not imitated.
const BASE_COMMANDS = [
  { name: "my-skill", description: "A skill with a hint", argumentHint: "<topic>" },
  { name: "demo:review", description: "A plugin command" },
  { name: "project-cmd", description: "The project's own command", source: "project" },
  { name: "compact", description: "Summarise the conversation", argumentHint: "[focus]", builtin: true },
  { name: "context", description: "Show the context usage", builtin: true },
  { name: "clear", description: "Clear the conversation", builtin: true, aliases: ["reset", "new"] },
  { name: "config", description: "Change settings", builtin: true },
  { name: "rename", description: "Rename the session", builtin: true },
  { name: "doctor", description: "Check the installation", builtin: true },
  { name: "recap", description: "Recap the conversation so far", builtin: true },
  { name: "goal", description: "Set a goal for the session", argumentHint: "[goal]", builtin: true },
  { name: "skill-doctor", description: "Show the loaded skills", builtin: true },
  { name: "reload-skills", description: "Reload the skills", builtin: true },
  { name: "usage-credits", description: "Open the credits page", builtin: true, aliases: ["credits"] },
];
// A title with "[many-commands]" advertises 41 more skills (one with a very long name) (a list that has to scroll on a short screen).
/** The list a task with this title gets. */
export function commandList(title) {
  const list = [...BASE_COMMANDS];
  const many = title.includes("[many-commands]");
  if (many) for (let i = 1; i <= 40; i++) list.push({ name: `bulk-${String(i).padStart(2, "0")}`, description: `Bulk skill number ${i}` });
  // ...and one name that does not fit a phone row, with a hint and a description (the name must win the space).
  if (many) list.push({ name: "demo-plugin:a-very-long-command-name-for-phones", description: "A long description that has to give way first", argumentHint: "<some argument>" });
  return list;
}

/** A repository change, two pull request lines (one linkable on GitHub, one plain http) and a notice with a terminal hint; the repeats prove "once". */
export function publishedLines(cwd) {
  const pr = { type: "system", subtype: "code_change_published", provider: "github", url: "https://github.com/example-org/demo/pull/12", repo: "example-org/demo", identifier: "12", action: "created", branch: "feature/demo" };
  const other = { ...pr, provider: "gitea", url: "http://git.example.test/demo/pulls/3", repo: "demo", identifier: "3" };
  const notice = { type: "system", subtype: "notification", key: "stop-hook-error", text: "Stop hook failed \u00b7 ctrl+o to view", priority: "low" };
  return [{ type: "system", subtype: "vcs_state_changed", kind: "push", branch: "feature/demo", cwd }, pr, pr, other, notice, notice];
}

// The real CLI's echo of a typed command carries the arguments in a <command-args> element when there are any (recorded live, unit 3b).
export const commandEcho = (cmd, text) => {
  const args = text.trim().split(/\s+/).slice(1).join(" ");
  return `<command-message>${cmd.name}</command-message>\n<command-name>/${cmd.name}</command-name>${args ? `\n<command-args>${args}</command-args>` : ""}`;
};

/** `interim`: text for the user inside a thinking block between two tool calls (the shape seen in real logs: an empty thinking block, one with text, a tool call). */
export function interimLines(id) {
  const toolId = id("toolu");
  const content = [{ type: "thinking", thinking: "" }, { type: "thinking", thinking: "Noted, I look at the readme first." }, { type: "tool_use", id: toolId, name: "Read", input: { file_path: "README.md" } }];
  return [
    { type: "assistant", message: { id: id("msg"), role: "assistant", content } },
    { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolId, content: "# Demo", is_error: false }] } },
  ];
}
