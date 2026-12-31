/*
 * chat-frames.ts — what each client frame does (FR-01.86, AC-2, AC-4, AC-5, AC-7,
 * E-4, E-10). The session builds the stdin line and validates the id, kind and
 * mode; this module orders the steps (start the process first, then the message)
 * and writes the line.
 */
import { assertNotClear } from "./chat-clear-check.js";
import { isOfferedModel } from "./chat-known-models.js";
import { ChatSession } from "./chat-session.js";
import type { TakeBackReply } from "./chat-take-back.js";
import { ChatRefusal, type ChatClientFrame } from "./chat-types.js";

export interface FrameContext {
  session: ChatSession;
  ensureProcess(): Promise<void>;
  prepareText?(text: string): string;
  write(line: string): void;
  /** A change the session confirmed itself, without a line to the child. */
  confirmed?(): void;
  imageOk(path: string): boolean;
  hasProcess(): boolean;
  /** Answers the socket that sent the frame, and nobody else (also later, when the CLI answers). */
  reply?: TakeBackReply;
  /** End the chat of this task (reason `stopped`): kills the child, or cancels a start in flight. */
  end(): void;
}

function writeOrConfirm(ctx: FrameContext, line: string | null): void {
  if (line === null) ctx.confirmed?.();
  else ctx.write(line);
}

export async function handleClientFrame(ctx: FrameContext, frame: ChatClientFrame): Promise<void> {
  const { session } = ctx;
  switch (frame.type) {
    case "send": {
      const images = frame.images ?? [];
      if (frame.text.trim() === "" && images.length === 0) throw new ChatRefusal("invalid_frame", "an empty message");
      assertNotClear(frame.text, session.cmds.clearNames); // before the process is ensured and before anything is written (E-8)
      if (frame.clientId && session.msgs.takeBack.tookBack(frame.clientId)) throw new ChatRefusal("message_taken_back"); // a retry of a message that was taken back: said, never silently dropped
      if (!images.every((p) => ctx.imageOk(p))) throw new ChatRefusal("image_not_allowed");
      // A client id this session already accepted: the same send arriving twice (a retry after a lost acknowledgement) is dropped (D-1).
      if (frame.clientId && session.hasAccepted(frame.clientId)) return;
      await ctx.ensureProcess();
      if (frame.clientId && session.hasAccepted(frame.clientId)) return; // an identical send got in while this one waited for the start
      ctx.write(session.addUserMessage(ctx.prepareText?.(frame.text) ?? frame.text, images, frame.clientId));
      return;
    }
    case "take_back": {
      const asked = session.msgs.takeBack.ask(frame.id, frame.action, ctx.reply ?? (() => {}), ctx.imageOk);
      if (!asked) return; // answered already
      try {
        ctx.write(asked.line);
      } catch {
        session.msgs.takeBack.abort(asked.requestId); // the line cannot be written: the asker is told
      }
      return;
    }
    case "take_back_done":
      session.msgs.takeBack.done(frame.id);
      return;
    case "permission":
      ctx.write(session.decidePermission(frame.id, frame.decision, frame.message, frame.remember === true));
      return;
    case "answer":
      ctx.write(session.answerQuestion(frame.id, frame.answers));
      return;
    case "plan":
      ctx.write(session.decidePlan(frame.id, frame.decision === "approve"));
      return;
    case "ping":
      return; // answered by the socket, never reaches the session
    case "end":
      ctx.end(); // allowed in every state, `starting` included
      return;
    case "stop":
      if (session.meta().status === "starting" || session.handshaking()) { // spawned, not ready: there is no turn to interrupt, so the chat is ended
        ctx.end();
        return;
      }
      if (!ctx.hasProcess()) throw new ChatRefusal("not_running");
      if (session.interruptOutstanding) return; // one interrupt is enough
      if (!session.isRunning && !session.hasPending()) return; // nothing to interrupt: a no-op, nothing is written
      ctx.write(session.interrupt());
      return;
    case "set_mode":
      ChatSession.checkMode(frame.mode); // before every state check: bypassPermissions never reaches the CLI
      if (session.meta().status === "starting") throw new ChatRefusal("turn_running", "the mode changes between turns");
      if (!ctx.hasProcess()) { session.storeStartValue("mode", frame.mode); return; } // no process yet: the value is the start's (AC-13)
      if (session.isRunning) throw new ChatRefusal("turn_running", "the mode changes between turns");
      writeOrConfirm(ctx, session.setMode(frame.mode));
      return;
    case "set_model": {
      const model = frame.model;
      if (model !== null && !isOfferedModel(ChatSession.checkModel(model), session.st.models)) throw new ChatRefusal("invalid_model", "that model is not on the list the CLI gave");
      if (session.meta().status === "starting") throw new ChatRefusal("turn_running", "the model changes between turns");
      if (!ctx.hasProcess()) { session.storeStartValue("model", model); return; }
      if (model === null) throw new ChatRefusal("invalid_model", "the default model can only be chosen before Claude has started"); // a live process cannot drop its model
      if (session.isRunning) throw new ChatRefusal("turn_running", "the model changes between turns");
      writeOrConfirm(ctx, session.setModel(model));
      return;
    }
  }
}
