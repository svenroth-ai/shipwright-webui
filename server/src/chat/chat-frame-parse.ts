/*
 * chat-frame-parse.ts — validate one inbound WebSocket message (FR-01.86, E-13).
 * The size cap is checked BEFORE any parse; a frame of the wrong shape is
 * `invalid_frame`, never an exception.
 */
import { CHAT_LIMITS } from "./chat-limits.js";
import { ChatRefusal, type ChatClientFrame } from "./chat-types.js";

const isStr = (v: unknown): v is string => typeof v === "string";
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseClientFrame(raw: string): ChatClientFrame {
  if (Buffer.byteLength(raw, "utf8") > CHAT_LIMITS.inboundFrameBytes) throw new ChatRefusal("frame_too_large");
  let f: unknown;
  try {
    f = JSON.parse(raw);
  } catch {
    throw new ChatRefusal("invalid_frame", "not JSON");
  }
  const bad = (why: string): never => { throw new ChatRefusal("invalid_frame", why); };
  if (!isRec(f) || !isStr(f.type)) return bad("no type");
  switch (f.type) {
    case "send":
      if (!isStr(f.text)) return bad("text");
      if (f.images !== undefined && !(Array.isArray(f.images) && f.images.length <= 10 && f.images.every(isStr))) return bad("images");
      return { type: "send", text: f.text, ...(f.images ? { images: f.images as string[] } : {}) };
    case "permission":
      if (!isStr(f.id) || (f.decision !== "allow" && f.decision !== "deny")) return bad("permission");
      return { type: "permission", id: f.id, decision: f.decision, ...(isStr(f.message) ? { message: f.message } : {}), ...(f.remember === true ? { remember: true } : {}) };
    case "answer":
      if (!isStr(f.id) || !isRec(f.answers) || !Object.values(f.answers).every(isStr)) return bad("answer");
      return { type: "answer", id: f.id, answers: f.answers as Record<string, string> };
    case "plan":
      if (!isStr(f.id) || (f.decision !== "approve" && f.decision !== "keep_planning")) return bad("plan");
      return { type: "plan", id: f.id, decision: f.decision };
    case "ping":
      return { type: "ping" };
    case "stop":
      return { type: "stop" };
    case "end":
      return { type: "end" };
    case "set_mode":
      if (!isStr(f.mode)) return bad("mode");
      return { type: "set_mode", mode: f.mode };
    case "set_model":
      if (!isStr(f.model)) return bad("model");
      return { type: "set_model", model: f.model };
    default:
      return bad("unknown type");
  }
}
