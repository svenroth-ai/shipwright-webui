// The queue of the stand-in CLI (fake-claude.mjs): one turn at a time; a message waiting in it can be cancelled or taken mid-turn.
// A user line with a `uuid` is announced like the real CLI does it (command_lifecycle queued, started, completed) and replayed with that uuid. It waits
// while a turn runs, is written to the session file only when it starts, and `cancel_async_message` takes it out (cancelled: true; false once started).
// Words:  hold    one tool line, then silence until interrupt (a turn that stands still while a test acts on a waiting message)
//         pickup  a tool runs, then the next waiting message is taken AT THE TOOL BOUNDARY (replay, started, a `queued_command` attachment in the
//                 session file) and answered in the same turn
// Title switches: "[no-take-back]" answers the cancel with unsupported_request; "[take-late]" starts the message first and then answers
// cancelled: false; "[slow-take-back]" cancels at once and answers 2.5 s later (a page can leave meanwhile); "[newest-first]" starts the
// newest waiting message first, so an older one keeps waiting behind it; "[die-while-waiting]" exits 2 s after a message was queued behind a
// turn, without having started on it (a crash); "[die-on-eof]" exits when stdin closes even while a turn runs (a killed server).

/** `turn` plays one message; the rest are the stand-in's line writers. */
export function createQueue({ out, record, turn, say, result, id, sleep, title, interrupted }) {
  const queue = [];
  const midTurn = [];
  let pumping = false;
  let closing = false;
  const lifecycle = (uuid, state) => { if (uuid) out({ type: "command_lifecycle", command_uuid: uuid, state }); };

  async function pump() {
    if (pumping) return;
    pumping = true;
    while (queue.length > 0) {
      const next = title.includes("[newest-first]") ? queue.pop() : queue.shift();
      if (next.run) await next.run();
      else {
        lifecycle(next.uuid, "started");
        record({ type: "user", message: { role: "user", content: next.content } });
        await turn(next.content, next.uuid);
        lifecycle(next.uuid, "completed");
        for (const uuid of midTurn.splice(0)) lifecycle(uuid, "completed");
      }
    }
    pumping = false;
    if (closing) process.exit(0);
  }
  function enqueue(entry) { queue.push(entry); void pump(); }

  /** Takes the waiting message `uuid` into the running turn, as the real CLI does at a tool boundary; returns its text or null. */
  function takeMidTurn(uuid) {
    const at = queue.findIndex((q) => q.uuid && q.uuid === uuid);
    if (at < 0) return null;
    const [entry] = queue.splice(at, 1);
    out({ type: "user", message: { role: "user", content: entry.content }, parent_tool_use_id: null, uuid: entry.uuid, isReplay: true });
    lifecycle(entry.uuid, "started");
    midTurn.push(entry.uuid);
    record({ type: "attachment", isSidechain: false, timestamp: new Date().toISOString(), attachment: { type: "queued_command", prompt: entry.content, source_uuid: entry.uuid, commandMode: "prompt", rowSource: "local" } });
    return entry.content;
  }
  const toolUse = (command) => {
    const toolId = id("toolu");
    out({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "tool_use", id: toolId, name: "Bash", input: { command, description: "Wait" } }] } });
    return toolId;
  };

  return {
    enqueue,
    /** One `user` line from stdin. */
    user(m) {
      const content = typeof m.message?.content === "string" ? m.message.content : "";
      const uuid = typeof m.uuid === "string" ? m.uuid : undefined;
      lifecycle(uuid, "queued");
      if (pumping && title.includes("[die-while-waiting]")) setTimeout(() => process.exit(1), 2000);
      enqueue({ uuid, content });
    },
    cancel(m) {
      const uuid = m.request.message_uuid;
      if (title.includes("[no-take-back]")) return out({ type: "control_response", response: { subtype: "error", request_id: m.request_id, error: "Unsupported control request subtype: cancel_async_message", error_code: "unsupported_request" } });
      if (title.includes("[take-late]")) takeMidTurn(uuid); // it has started by the time the cancel arrives
      const at = queue.findIndex((q) => q.uuid && q.uuid === uuid);
      if (at < 0) return out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: { cancelled: false } } });
      queue.splice(at, 1);
      lifecycle(uuid, "cancelled");
      const answer = () => out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: { cancelled: true, message_uuid: uuid } } });
      if (title.includes("[slow-take-back]")) setTimeout(answer, 2500);
      else answer();
    },
    /** `hold` prints its own result; "ended" tells the caller to print none. */
    async hold() {
      toolUse("sleep 600");
      while (!interrupted()) await sleep(50);
      result("error_during_execution");
      return "ended";
    },
    async pickup() {
      const toolId = toolUse("sleep 4");
      for (let i = 0; i < 300 && !queue.some((q) => q.uuid); i++) await sleep(100);
      await sleep(2500); // the message stays visibly waiting for a moment
      out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolId, content: "done waiting", is_error: false }] } });
      const picked = takeMidTurn(queue.find((q) => q.uuid)?.uuid);
      await say(picked === null ? "Nothing was waiting." : `Picked up: ${picked}`);
    },
    close() {
      closing = true;
      if (title.includes("[die-on-eof]")) process.exit(0); // like the real CLI when its server is killed: a running turn ends with it
      if (!pumping) process.exit(0);
    },
  };
}
