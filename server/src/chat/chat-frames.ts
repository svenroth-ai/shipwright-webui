/*
 * chat-frames.ts — what each client frame does (FR-01.86, AC-2, AC-4, AC-5, AC-7,
 * E-4, E-10). The session builds the stdin line and validates the id, kind and
 * mode; this module orders the steps (start the process first, then the message)
 * and writes the line.
 */
import { ChatSession } from "./chat-session.js";
import { ChatRefusal, type ChatClientFrame } from "./chat-types.js";

export interface FrameContext {
  session: ChatSession;
  ensureProcess(): Promise<void>;
  write(line: string): void;
  imageOk(path: string): boolean;
  hasProcess(): boolean;
}

export async function handleClientFrame(ctx: FrameContext, frame: ChatClientFrame): Promise<void> {
  const { session } = ctx;
  switch (frame.type) {
    case "send": {
      const images = frame.images ?? [];
      if (frame.text.trim() === "" && images.length === 0) throw new ChatRefusal("invalid_frame", "an empty message");
      if (!images.every((p) => ctx.imageOk(p))) throw new ChatRefusal("image_not_allowed");
      await ctx.ensureProcess();
      ctx.write(session.addUserMessage(frame.text, images));
      return;
    }
    case "permission":
      ctx.write(session.decidePermission(frame.id, frame.decision, frame.message, frame.remember === true));
      return;
    case "answer":
      ctx.write(session.answerQuestion(frame.id, frame.answers));
      return;
    case "plan":
      ctx.write(session.decidePlan(frame.id, frame.decision === "approve"));
      return;
    case "stop":
      if (!ctx.hasProcess()) throw new ChatRefusal("not_running");
      if (!session.isRunning && !session.hasPending()) return; // nothing to interrupt: a no-op, nothing is written
      ctx.write(session.interrupt());
      return;
    case "set_mode":
      ChatSession.checkMode(frame.mode); // before every state check: bypassPermissions never reaches the CLI
      if (!ctx.hasProcess()) throw new ChatRefusal("not_running");
      if (session.isRunning) throw new ChatRefusal("turn_running", "the mode changes between turns");
      ctx.write(session.setMode(frame.mode));
      return;
    case "set_model":
      ChatSession.checkModel(frame.model);
      if (!ctx.hasProcess()) throw new ChatRefusal("not_running");
      if (session.isRunning) throw new ChatRefusal("turn_running", "the model changes between turns");
      ctx.write(session.setModel(frame.model));
      return;
  }
}
