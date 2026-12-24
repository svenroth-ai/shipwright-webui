/*
 * The withdrawn request line, the quiet notices with their link, a step's description and the running strip's row
 * (FR-01.86).
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ChatItem, DecisionState } from "../../types/chatWire";
import { StepSelectionProvider } from "../external/stepDetailSlot";
import { ChatRow } from "./ChatRows";
import { ChatStep } from "./ChatStep";
import { decisionLine, groupInfo } from "./chatToolSummary";
import { inputText, StepDetail } from "./StepDetail";
import type { ImagePreviews } from "./chatImages";
import type { ToolItem } from "./stepKind";

const permission = (state: DecisionState): Extract<ChatItem, { kind: "permission" }> => ({ kind: "permission", id: "req:1", toolName: "Write", input: { file_path: "a.txt" }, state });
const question = (state: DecisionState): Extract<ChatItem, { kind: "question" }> => ({ kind: "question", id: "req:2", questions: [], state });
const plan = (state: DecisionState): Extract<ChatItem, { kind: "plan" }> => ({ kind: "plan", id: "req:3", plan: "p", input: {}, state });
const unknown = "something_new" as DecisionState;

describe("a withdrawn request (W)", () => {
  // @covers FR-01.86
  it("says the same line for a permission, a question and a plan", () => {
    for (const item of [permission("withdrawn"), question("withdrawn"), plan("withdrawn")]) expect(decisionLine(item)).toBe("Claude withdrew this request");
  });

  // @covers FR-01.86
  it("never reads as denied or answered when the state is not known", () => {
    for (const item of [permission(unknown), question(unknown), plan(unknown)]) expect(decisionLine(item)).toBe("Closed");
  });

  // @covers FR-01.86
  it("is a muted line without a check mark and without the error state", () => {
    for (const state of ["withdrawn", unknown] as const) {
      const { unmount } = render(<ul><ChatStep item={permission(state)} /></ul>);
      const line = screen.getByTestId("chat-decision");
      expect(line.getAttribute("data-status")).not.toBe("error");
      expect(line.getAttribute("data-status")).not.toBe("done");
      expect(line.querySelector("svg")).toBeNull();
      unmount();
    }
    render(<ul><ChatStep item={permission("denied")} /></ul>);
    expect(screen.getByTestId("chat-decision")).toHaveAttribute("data-status", "error");
  });

  // @covers FR-01.86
  it("is named in the headline of its group, which does not count as failed", () => {
    const tool: ChatItem = { kind: "tool", id: "t", name: "Read", input: { file_path: "a.ts" }, status: "done" };
    expect(groupInfo([tool, permission("withdrawn")], false)).toMatchObject({ headline: "Read 1 file \u00b7 Claude withdrew this request", failed: false });
    expect(groupInfo([question("withdrawn")], false).headline).toBe("Claude withdrew this request");
  });
});

const noPreviews = { urlFor: () => null } as unknown as ImagePreviews;
const notice = (text: string, href?: string) => (
  <ChatRow row={{ type: "notice", key: "n", item: { kind: "notice", id: "n", level: "info", text, ...(href ? { href } : {}) } }} running={false} ready previews={noPreviews} onAnswer={() => undefined} onPlan={() => undefined} />
);

describe("a quiet notice with an address (P)", () => {
  // @covers FR-01.86
  it("shows the whole https address as a link in a new tab, with the GitHub mark for github.com only", () => {
    const { rerender } = render(notice("Pull request created: o/r #1 (github)", "https://github.com/o/r/pull/1"));
    const link = screen.getByRole("link");
    expect(link).toHaveTextContent("https://github.com/o/r/pull/1");
    expect(link).toHaveAttribute("href", "https://github.com/o/r/pull/1");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByTestId("chat-notice-github")).toBeInTheDocument();
    rerender(notice("Merge request created: o/r #1", "https://gitlab.com/o/r/-/merge_requests/1"));
    expect(screen.queryByTestId("chat-notice-github")).toBeNull();
    rerender(notice("x", "https://github.com.evil.test/o"));
    expect(screen.queryByTestId("chat-notice-github")).toBeNull();
  });

  // @covers FR-01.86
  it.each(["http://github.com/o", "javascript:alert(1)", "not an address"])("makes no link of %s, even if the server sent one", (href) => {
    render(notice("Pull request", href));
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByTestId("chat-notice-github")).toBeNull();
    expect(screen.getByTestId("chat-feed-notice")).toHaveTextContent(`Pull request ${href}`);
  });

  // @covers FR-01.86
  it("a notice without an address is its text only, and text is never markup", () => {
    render(notice("<b>Stop hook failed</b>"));
    expect(screen.getByTestId("chat-feed-notice").textContent).toBe("<b>Stop hook failed</b>");
  });
});

const tool = (name: string, input: Record<string, unknown>): ToolItem => ({ kind: "tool", id: "s1", name, input, status: "done", result: "ok" });
const detail = (item: ToolItem) => render(
  <QueryClientProvider client={new QueryClient()}>
    <StepSelectionProvider scope="t1"><StepDetail item={item} taskId="t1" onClose={() => undefined} /></StepSelectionProvider>
  </QueryClientProvider>,
);

describe("a command step's description (D)", () => {
  // @covers FR-01.86
  it("stands as its own line above the command, not inside the input block", () => {
    detail(tool("Bash", { command: "npm test", description: "Run the tests", timeout: 5 }));
    expect(screen.getByTestId("chat-step-description")).toHaveTextContent("Run the tests");
    expect(screen.getByTestId("chat-step-input").textContent).toBe("npm test\n\ntimeout: 5");
  });

  // @covers FR-01.86
  it("stays its own line when the command is empty, and is not inside the input block", () => {
    detail(tool("Bash", { command: "", description: "Run the tests" }));
    expect(screen.getByTestId("chat-step-description")).toHaveTextContent("Run the tests");
    expect(screen.queryByTestId("chat-step-input")).toBeNull();
    expect(inputText(tool("Bash", { command: "", description: "Run the tests", timeout: 5 }))).toBe("timeout: 5");
  });

  // @covers FR-01.86
  it("leaves agents, unknown tools and a value that is not text as they are", () => {
    expect(inputText(tool("Agent", { description: "Check", prompt: "p" }))).toBe("Check\n\nprompt: p");
    expect(inputText(tool("mcp__x__y", { description: "d" }))).toBe('{\n  "description": "d"\n}');
    expect(inputText(tool("Bash", { command: "ls", description: 4 }))).toBe("ls\n\ndescription: 4");
    detail(tool("mcp__x__y", { description: "d" }));
    expect(screen.queryByTestId("chat-step-description")).toBeNull();
  });
});

describe("the running strip stands side by side (R)", () => {
  const styles = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "styles");
  // @covers FR-01.86
  it("is one wrapping row, a long name is cut with an ellipsis and a touch entry is 44 px high", () => {
    const css = readFileSync(resolve(styles, "chat.css"), "utf8");
    expect(css).toMatch(/\.chat-running-list \{[^}]*display: flex; flex-wrap: wrap;/);
    expect(css).toMatch(/\.chat-live \{[^}]*grid-template-columns: minmax\(0, 668px\); justify-content: center;/); // the conversation's column, not the pane's edge
    expect(css).toMatch(/\.chat-running-item \{[^}]*max-width: min\(100%, \d+px\)/);
    expect(css).toMatch(/\.chat-running-text \{[^}]*text-overflow: ellipsis/);
    // An entry is one text line tall; its 44 px touch height is an unseen area around it.
    const detail = readFileSync(resolve(styles, "chat-detail.css"), "utf8");
    expect(detail).toMatch(/\.chat-running-btn \{[^}]*min-height: 24px;/);
    expect(detail).not.toMatch(/\.chat-running-btn \{[^}]*min-height: 44px/);
    expect(detail).toMatch(/\.chat-running-btn::after \{[^}]*height: 44px;/);
    expect(detail).toMatch(/\.chat-running-list \{ row-gap: 20px; \}/); // wrapped rows keep their touch areas apart
    expect(css).toMatch(/\.chat-running-progress \{[^}]*min-width: 0; overflow: hidden; text-overflow: ellipsis;/); // a long tool name is cut, not drawn over the next entry
    expect(css).toMatch(/@media \(max-width: 640px\) \{ \.chat-running-item \{ max-width: calc\(50% - 8px\); \}/); // two entries share one phone row
  });
});
