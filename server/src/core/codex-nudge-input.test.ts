import { expect, it, vi } from "vitest";
import { hasEmptyCodexPrompt, submitCodexNudge } from "./codex-nudge-input.js";

const prompt = "› Ask Codex to do anything\n\n  GPT-6.1-Sol medium · ~/project\n  ← for agents · ? for shortcuts";

// @covers FR-01.74/AC04
it("recognises an empty live Codex composer but not a draft or the shell underneath", () => {
  expect(hasEmptyCodexPrompt(prompt)).toBe(true);
  expect(hasEmptyCodexPrompt(prompt.replace("Ask Codex to do anything", "draft text"))).toBe(false);
  expect(hasEmptyCodexPrompt(`${prompt}\nPS C:\\project>`)).toBe(false);
  expect(hasEmptyCodexPrompt("")).toBe(false);
});

// @covers FR-01.74/AC04
it("does not queue a reminder and reports success only after the terminal accepts it", async () => {
  const write = vi.fn((_id: string, _bytes: string, _from?: string, done?: (error?: Error) => void) => done?.());
  const writeIdle = vi.fn(() => false);
  expect(await submitCodexNudge({ write, writeIdle }, "task", "bytes")).toBe(false);
  expect(write).not.toHaveBeenCalled();
  writeIdle.mockReturnValue(true);
  write.mockImplementationOnce((_id, _bytes, _from, done) => done?.(new Error("no session")));
  expect(await submitCodexNudge({ write, writeIdle }, "task", "bytes")).toBe(false);
  expect(await submitCodexNudge({ write, writeIdle }, "task", "bytes")).toBe(true);
});
