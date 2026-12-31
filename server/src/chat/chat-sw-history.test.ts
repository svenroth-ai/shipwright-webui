/* A 2.0 chat after a reload: the session file through the real history builder, then what the page shows of it. */
import { describe, expect, it } from "vitest";

import { swChatItems } from "../../../client/src/components/chat/swChatItems.js";
import type { SwOperatorMessage } from "../../../client/src/lib/swChatApi.js";
import { mapHistory } from "./chat-history.js";

const PICTURE = "img-1766400000000-0123abcd.png";
const attached = `[Attached image: /data/pastes/${PICTURE}]`;
/** As the core words a step today, and as it might tomorrow. */
const prompt = (messages: string[], head = "Read .shipwright/core.md. Execute only plan for change one. Target: Write it.") =>
  [head, ...(messages.length ? ["Operator messages for this turn:"] : []), ...messages.map((m, i) => `Message ${i + 1} (${m.length} characters):\n${m}`)].join("\n\n");

function reload(prompts: string[], messages: SwOperatorMessage[]) {
  const lines = prompts.flatMap((text, i) => [
    { type: "user", message: { role: "user", content: text }, timestamp: "2026-01-01T00:00:00Z" },
    { type: "assistant", message: { id: `m${i}`, role: "assistant", content: [{ type: "text", text: `answer ${i + 1}` }] } },
  ]).map((value, i) => ({ at: i * 100, text: JSON.stringify(value), value }));
  const { items } = mapHistory(lines as never, { now: 1 });
  return swChatItems([items], messages)[0]!.map((item) =>
    item.kind === "user" ? { me: item.text, ...(item.images ? { images: item.images } : {}) } : item.kind === "assistant_text" ? item.text : item.kind);
}

describe("the earlier conversation of a 2.0 change", () => {
  it("shows a message of pictures alone in its place", () => {
    expect(reload([prompt([]), prompt([attached])], [{ number: 1, text: attached }]))
      .toEqual(["answer 1", { me: "", images: [PICTURE] }, "answer 2"]);
  });

  it("shows no prompt however the core words it", () => {
    const other = "Do step two now.\n\nWhat the owner wrote:\n\nmake it blue";
    expect(reload([other], [{ number: 1, text: "make it blue" }])).toEqual([{ me: "make it blue" }, "answer 1"]);
    expect(reload(["Weiter mit Schritt drei."], [])).toEqual(["answer 1"]);
  });

  it("shows the same words given at two times at both, and keeps a message that reads like a prompt", () => {
    const like = "Read the notes. Execute only the tests for change one. Target: all.";
    expect(reload([prompt(["go on"]), prompt(["go on"]), prompt([like])], [{ number: 1, text: "go on" }, { number: 3, text: "go on" }, { number: 5, text: like }]))
      .toEqual([{ me: "go on" }, "answer 1", { me: "go on" }, "answer 2", { me: like }, "answer 3"]);
  });
});
