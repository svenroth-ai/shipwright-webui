/*
 * external/launch/terminal-handover.ts - a launch the chat cannot take makes the task a terminal task (FR-01.86, unit 4, R-17).
 *
 * When the launch route is about to answer `terminal` for a task that is SHOWN as a chat (Settings chat, eligible, no stored view), the
 * pty create gate would refuse the shell and the commands would land nowhere. So before the launch state is patched the task is
 * handed to the terminal through the same function the view route uses (the single writer of the field; it ends a live chat). A
 * refusal (a running answer needs a confirmation, a write failure, a handover in progress) is answered as it is and nothing changes.
 */
import type { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { closeTerminalSockets } from "../../terminal/ws-sockets.js";
import { registryHandoverChat } from "../task-view/routes.js";
import { switchTaskView, type HandoverChat, type HandoverPty, type HandoverResult } from "../task-view/handover.js";
import type { LaunchChatPort } from "./chat-target.js";

export interface ToTerminalDeps {
  store: SdkSessionsStore;
  ptyManager: { get(taskId: string): unknown };
  chatPort: LaunchChatPort;
  /** Test seam: replaces the call into the handover module. */
  toTerminal?: (taskId: string) => Promise<HandoverResult>;
  chat?: HandoverChat;
}

/** True when this task is shown as a chat right now (the setting read fresh, eligibility, no stored view). */
export async function shownAsChat(port: LaunchChatPort, task: ExternalTask): Promise<boolean> {
  const facts = await port.facts(task);
  return facts !== null && facts.chatSelected && !facts.ineligible;
}

/** Null when nothing is needed (the task is not shown as a chat); else the handover's answer (200 = now a terminal task). */
export async function handOverToTerminalIfChat(deps: ToTerminalDeps, task: ExternalTask): Promise<HandoverResult | null> {
  if (!(await shownAsChat(deps.chatPort, task))) return null;
  const run = deps.toTerminal ?? ((id: string) => switchTaskView({ store: deps.store, pty: deps.ptyManager as HandoverPty, chat: deps.chat ?? registryHandoverChat, closeTerminalSockets: (t) => void closeTerminalSockets(t) }, id, "terminal", false));
  return run(task.taskId);
}
