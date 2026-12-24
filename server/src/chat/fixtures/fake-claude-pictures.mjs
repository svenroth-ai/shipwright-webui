// The picture words of the scripted stand-in (fake-claude.mjs, FR-01.86):
//   sendfile    a successful SendUserFile naming a picture and a text file OUTSIDE the project folder, then a ~6 s step
//   sendfailed  a SendUserFile whose result is an error (denied): no picture
//   readshot    a Read whose result carries a base64 image block
//   filler      a very long reply, to push what stands above far out of view
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==";
export const PICTURE_WORDS = new Set(["sendfile", "sendfailed", "readshot", "filler"]);

export async function pictureTurn(word, { out, record, id, say, sleep }) {
  // As the real CLI: the call and its result reach stdout and the transcript.
  const both = (line) => { out(line); record(line); };
  const call = (name, input) => {
    const toolId = id("toolu");
    both({ type: "assistant", message: { id: id("msg"), role: "assistant", content: [{ type: "tool_use", id: toolId, name, input }] } });
    return toolId;
  };
  const answer = (toolId, content, isError = false) => both({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolId, content, is_error: isError }] } });
  if (word === "filler") return say(Array.from({ length: 200 }, (_, i) => `Paragraph ${i + 1} of the long reply.`).join("\n\n"), 2);
  if (word === "readshot") {
    answer(call("Read", { file_path: "shot.png" }), [{ type: "image", source: { type: "base64", media_type: "image/png", data: PNG } }]);
    return say("I looked at the screenshot.");
  }
  const scratch = mkdtempSync(join(tmpdir(), "fake-scratch-"));
  const files = [join(scratch, "shot.png"), join(scratch, "notes.txt")];
  writeFileSync(files[0], Buffer.from(PNG, "base64"));
  writeFileSync(files[1], "notes");
  const sent = call("SendUserFile", { files, caption: "The start page", status: "normal" });
  if (word === "sendfailed") {
    answer(sent, "The user doesn't want to proceed with this tool use.", true);
    return say("Sending was refused.");
  }
  answer(sent, "2 files sent");
  const step = call("Bash", { command: "npm test", description: "Run the tests" });
  await sleep(6000);
  answer(step, "all green");
  await say("Sent you the picture.");
}
