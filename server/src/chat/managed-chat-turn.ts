import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildChatArgv, CHAT_FIXED_FLAGS } from "./chat-argv.js";
import { checkedChatCli } from "./chat-checks.js";
import { ChatProcess } from "./chat-process.js";
import { randomUUID } from "node:crypto";
import { readModels } from "./chat-models.js";
import { encodeInitialize, parseCliLine } from "./chat-protocol.js";
import { ChatRefusal, type ChatClientFrame } from "./chat-types.js";
import { writeLine, type Entry } from "./chat-manager-entry.js";
import type { ChatDeps } from "./chat-deps.js";
import type { AssistantConversationRuntime, ConversationResult } from "./assistant-conversation.js";
import { type TurnLaunch } from "../routes/org-assistant-chat-contract.js";

export function managedChatArgv(launch: TurnLaunch, promptFile: string): string[] {
  const limits = [...(launch.maxUsd === null ? [] : ["--max-budget-usd", String(launch.maxUsd)]), "--append-system-prompt-file", promptFile];
  if (launch.native && launch.mode && launch.mode !== "dontAsk") {
    return [...buildChatArgv({
      task: {sessionUuid: launch.sessionId, cwd: launch.cwd, title: "Assistant conversation", pluginDirs: []},
      sessionExists: launch.resume, mode: launch.mode, model: launch.model,
      extraAddDirs: launch.images?.length ? [path.dirname(launch.images[0])] : [],
    }), ...limits];
  }
  // Legacy hosts and explicit discussion-only turns cannot acquire tools.
  return [...CHAT_FIXED_FLAGS, "--safe-mode", "--model", launch.model,
    "--permission-mode", launch.mode ?? "dontAsk", "--tools", "", "--disallowedTools", "*", "--no-chrome",
    "--strict-mcp-config", "--mcp-config", JSON.stringify({mcpServers:{}}), "--setting-sources", "",
    "--disable-slash-commands", "--settings", JSON.stringify({disableAllHooks:true,enabledPlugins:{},autoUpdates:false}),
    "--max-turns", "1", "--system-prompt-snapshot", "off",
    launch.resume ? "--resume" : "--session-id", launch.sessionId, ...limits];
}

// An approval must still belong to the running authorized process after the asynchronous access check.
export async function checkManagedDecision(deps: ChatDeps, e: Entry, frame: ChatClientFrame): Promise<ChatRefusal|null> {
  const proc = e.proc;
  if (!proc || !e.managedWarm?.native || e.managedWarm.available) return new ChatRefusal("invalid_frame");
  const deny = frame.type==="permission" && frame.decision==="deny" ||
    frame.type==="plan" && frame.decision==="keep_planning";
  if (!deny && !await deps.assistantConversations?.currentAuthorization(e.taskId, deps.folderTrust).catch(() => false))
    return new ChatRefusal("session_ended","Access changed. Stop the turn and review the conversation.");
  return e.proc !== proc || proc.hasExited || e.cancelled || e.managedWarm.available ? new ChatRefusal("session_ended") : null;
}

const interrupted = (): ConversationResult => ({status:"interrupted",reply:"",costUsd:null});
interface Ports { deps: ChatDeps; runtime: AssistantConversationRuntime; settled: (entry: Entry, result: ConversationResult, warning?:string) => void }

/** Never send a changed model or permission selection to an idle child with the old flags. */
export async function retireChangedProcess(entry: Entry, next: TurnLaunch): Promise<void> {
  const warm=entry.managedWarm, proc=entry.proc;
  if (!proc || proc.hasExited || warm?.available && warm.model===next.model && warm.mode===next.mode && (!next.images?.length || warm.images) && warm.native===next.native && warm.maxUsd===next.maxUsd) return;
  if (warm) warm.available=false;
  proc.kill();
  for (let i=0; i<100 && !proc.hasExited; i++) await new Promise(resolve=>setTimeout(resolve,50));
  if (!proc.hasExited || entry.cancelled) throw new ChatRefusal("session_ended","The previous chat process has not closed safely.");
}

/** Start exactly one reserved Claude turn in the existing manager entry and shared stream reducer. */
export function spawnManagedTurn(ports: Ports, entry: Entry, launch: TurnLaunch, text: string, turnId: string): void {
  const {deps,runtime} = ports;
  if (entry.cancelled) throw new ChatRefusal("start_cancelled");
  if (!runtime.verifyCwd(launch) || !deps.folderTrust(launch.cwd).trusted) throw new ChatRefusal("folder_not_trusted", "Trust the Leadwright work folder locally before starting the assistant conversation.");
  const {cli} = checkedChatCli(deps);
  const folder = mkdtempSync(path.join(os.tmpdir(),"lw-operator-chat-"));
  const promptFile = path.join(folder,"prompt.txt");
  const cleanup = () => { try { unlinkSync(promptFile); } catch { /* already removed */ } try { rmdirSync(folder); } catch { /* empty folder only */ } };
  let result: ConversationResult | undefined;
  const catalogueRequest=randomUUID();
  let currentTurn = true;
  let confirmed = !launch.mode;
  let rejected = false;
  const initialCost = launch.sessionCostUsd;
  let cumulative = initialCost;
  let exitTimer: ReturnType<typeof setTimeout> | undefined;
  let restingTimer: ReturnType<typeof setTimeout> | undefined;
  let proc: ChatProcess;
  try {
    writeFileSync(promptFile, launch.appendSystemPrompt, { mode:0o600, flag:"wx" });
    entry.session.boundSessionId = launch.sessionId;
    const env = { ...deps.env() };
    if (!launch.native) {
      env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS = "1";
      env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = "1";
    }
    delete env.CLAUDE_CODE_RESUME_INTERRUPTED_TURN;
    proc = new ChatProcess(deps.spawn,cli.file,[...cli.prefix,...managedChatArgv(launch,promptFile)], {cwd:launch.cwd,env}, {
      onLine(line) {
        if (rejected || entry.proc !== proc || entry.session.isEnded) return;
        const event = parseCliLine(line);
        if (event.kind==="control_response" && event.requestId===catalogueRequest) {
          // Legacy discussion-only sessions use the model list without commands.
          const models=event.ok && readModels(event.response);
          if (models) entry.session.st.setModels(models);
          return;
        }
        if (launch.mode) {
          if (event.kind==="init") {
            confirmed=event.model===launch.model && event.permissionMode===launch.mode && event.sessionId===launch.sessionId;
            rejected = !confirmed || (!launch.native && !!event.tools?.length);
          } else if (event.kind==="mode_status") {
            const warm = entry.managedWarm;
            if (warm?.planApproved && event.permissionMode==="default") {
              warm.mode="default";
              warm.planApproved=false;
            } else rejected=event.permissionMode!==warm?.mode;
          }
          else if (!confirmed && (event.kind==="stream" || event.kind==="assistant" || event.kind==="result")) rejected=true;
          if (rejected) {
            // Keep the full reservation. Neither output nor a buffered cost from a refused process is authoritative.
            result=interrupted();
            if (entry.managedWarm) entry.managedWarm.available=false;
            proc.kill();
            return;
          }
        }
        if (event.kind==="permission_request" && (!confirmed || !currentTurn || !launch.native)) {
          rejected=true; result=interrupted(); proc.kill(); return;
        }
        const signal = entry.session.feed(event);
        entry.lastActivity = deps.now();
        if (signal) { if(currentTurn) result ??= interrupted(); proc.kill(); return; }
        if (event.kind !== "result" || result || !currentTurn) return;
        const reply = event.text ?? "";
        result = {status:!event.isError && reply.length <= 200000 ? "completed" : "interrupted", reply:reply.length <= 200000 ? reply : "", costUsd:null, ...(event.costUsd !== null && Number.isFinite(event.costUsd) && event.costUsd >= 0 && !event.isError ? {sessionCostUsd:event.costUsd} : {})};
        entry.session.setStatus("running"); // keep the next send disabled while exit and durable settlement are pending
        const total = result.sessionCostUsd;
        const keepWarm = result.status==="completed" && total!==undefined && initialCost!==undefined && cumulative!==undefined && total>=cumulative && (launch.maxUsd===null || total-initialCost<launch.maxUsd*0.8);
        cumulative=total;
        if(keepWarm && entry.managedWarm) {
          currentTurn=false;
          entry.managedWarm.available=true;
          ports.settled(entry,result);
          restingTimer=setTimeout(()=>{
            if(entry.managedWarm?.available){
              entry.managedWarm.available=false;
              proc.endStdin();
              exitTimer=setTimeout(()=>proc.kill(),5000);
              exitTimer.unref?.();
            }
          },5*60_000);
          restingTimer.unref?.();
        } else {
          proc.endStdin();
          exitTimer = setTimeout(() => proc.kill(), 5000);
          exitTimer.unref?.();
        }
      },
      onOversize() { if(currentTurn) result = interrupted(); proc.kill(); },
      onFault() { if(currentTurn) result ??= interrupted(); proc.kill(); },
      onExit() {
        clearTimeout(exitTimer); clearTimeout(restingTimer); cleanup();
        if (entry.proc !== proc) return;
        entry.session.tools.reset();
        entry.managedWarm=undefined;
        if(currentTurn) ports.settled(entry,result ?? interrupted(),rejected || !confirmed
          ? "Claude did not confirm the selected model and mode. Check the available choices before retrying." : undefined);
      },
    });
    entry.proc = proc;
    entry.session.bindTools(!launch.native || !launch.mode || launch.mode === "dontAsk", line => proc.write(line));
    entry.managedWarm={images:!!launch.images?.length,native:launch.native,maxUsd:launch.maxUsd,model:launch.model,mode:launch.mode,
      available:false,
      send(next,text,id){
        if(!entry.managedWarm?.available || next.sessionId!==launch.sessionId || next.policyHash!==launch.policyHash || !next.resume || next.sessionCostUsd!==cumulative || proc.hasExited || entry.cancelled) {
          proc.kill();
          throw new ChatRefusal("session_ended","The saved conversation has changed. Reconnect before sending again.");
        }
        if (!runtime.verifyCwd(next) || !deps.folderTrust(next.cwd).trusted) {
          entry.managedWarm.available=false;
          proc.kill();
          throw new ChatRefusal("folder_not_trusted","Review folder trust before sending to this conversation.");
        }
        clearTimeout(restingTimer);
        entry.managedWarm.available=false;
        currentTurn=true;
        result=undefined;
        proc.write(entry.session.addUserMessage(text,next.images,id));
      },
    };
    proc.write(launch.native ? entry.session.requestCommands() : encodeInitialize(catalogueRequest));
    proc.write(entry.session.addUserMessage(text,launch.images,turnId));
  } catch (err) {
    if (entry.proc && !entry.proc.hasExited) { entry.proc.kill(); return; }
    cleanup();
    throw err instanceof ChatRefusal ? err : new ChatRefusal("spawn_failed", "Claude could not start this assistant conversation.");
  }
}
