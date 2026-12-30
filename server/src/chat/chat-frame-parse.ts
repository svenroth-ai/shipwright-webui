/*
 * chat-frame-parse.ts — validate one inbound WebSocket message (FR-01.86, E-13).
 * The size cap is checked BEFORE any parse; a frame of the wrong shape is
 * `invalid_frame`, never an exception.
 */
import { creatorLibrarySelection } from "../core/creator-conversation-contract.js";
import { CHAT_LIMITS } from "./chat-limits.js";
import { ChatRefusal, isChatMode, type AssistantOptions, type ChatClientFrame } from "./chat-types.js";

const isStr = (v: unknown): v is string => typeof v === "string";
/** Letters, digits and hyphen only (a client-made id is echoed back and stored). Plain character checks. */
const isSafeId = (v: string): boolean => Array.from(v).every((c) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "-");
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
      if (f.clientId !== undefined && !(isStr(f.clientId) && f.clientId.length > 0 && f.clientId.length <= 64 && isSafeId(f.clientId))) return bad("clientId");
      const options = f.assistantOptions;
      if (options !== undefined && (!isRec(options) || Object.keys(options).length !== 2 ||
        !isStr(options.model) || !/^claude-[a-z0-9-]{1,90}$/.test(options.model) ||
        (options.mode !== "dontAsk" && !isChatMode(options.mode)) || f.creator !== undefined))
        return bad("assistantOptions");
      const creator = f.creator;
      if (creator !== undefined && (!isRec(creator) || !Number.isSafeInteger(creator.revision) || Number(creator.revision) < 0 ||
          Object.keys(creator).some(key => !["revision", "reference", "restart", "librarySkill"].includes(key)) ||
          (creator.reference !== undefined && (!isStr(creator.reference) || !/^[a-z][a-z0-9-]{0,63}\/references\/[a-z0-9][a-z0-9_-]{0,63}\.md$/.test(creator.reference))) ||
          (creator.restart !== undefined && creator.restart !== true) ||
          (creator.librarySkill !== undefined && !creatorLibrarySelection(creator.librarySkill)))) return bad("creator");
      return { type: "send", text: f.text, ...(options ? {assistantOptions:{model:options.model,mode:options.mode} as AssistantOptions} : {}), ...(f.images ? { images: f.images as string[] } : {}), ...(isStr(f.clientId) ? { clientId: f.clientId } : {}), ...(creator !== undefined ? { creator: creator as Extract<ChatClientFrame, { type: "send" }>["creator"] } : {}) };
    case "permission":
      if (!isStr(f.id) || (f.decision !== "allow" && f.decision !== "deny")) return bad("permission");
      return { type: "permission", id: f.id, decision: f.decision, ...(isStr(f.message) ? { message: f.message } : {}), ...(f.remember === true ? { remember: true } : {}) };
    case "answer":
      if (!isStr(f.id) || !isRec(f.answers) || !Object.values(f.answers).every(isStr)) return bad("answer");
      return { type: "answer", id: f.id, answers: f.answers as Record<string, string> };
    case "plan":
      if (!isStr(f.id) || (f.decision !== "approve" && f.decision !== "keep_planning")) return bad("plan");
      return { type: "plan", id: f.id, decision: f.decision };
    case "take_back":
      if (!isStr(f.id) || (f.action !== "edit" && f.action !== "remove")) return bad("take_back");
      return { type: "take_back", id: f.id, action: f.action };
    case "take_back_done":
      if (!isStr(f.id)) return bad("take_back_done");
      return { type: "take_back_done", id: f.id };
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
      if (!isStr(f.model) && f.model !== null) return bad("model"); // null = back to the default model (before a process exists)
      return { type: "set_model", model: f.model };
    default:
      return bad("unknown type");
  }
}
