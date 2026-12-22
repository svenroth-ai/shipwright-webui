/*
 * The three request cards and the activity line (FR-01.86: AC-2, AC-3, AC-4).
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { ChatActivity, decisionLine } from "./ChatActivity";
import { ChatPermissionCard } from "./ChatPermissionCard";
import { ChatPlanCard } from "./ChatPlanCard";
import { ChatQuestionCard, answerOf } from "./ChatQuestionCard";

type Of<K extends ChatItem["kind"]> = Extract<ChatItem, { kind: K }>;
const perm = (over: Partial<Of<"permission">> = {}): Of<"permission"> => ({ kind: "permission", id: "req:1", toolName: "Write", input: { file_path: "a/hello.txt", content: "hi" }, state: "pending", ...over });
const ask = (questions: Of<"question">["questions"]): Of<"question"> => ({ kind: "question", id: "req:2", questions, state: "pending" });
const q1 = { question: "Which colour?", header: "Colour", options: [{ label: "Red" }, { label: "Green" }] };
const q2 = { question: "Which fruits?", multiSelect: true, options: [{ label: "Apple" }, { label: "Pear" }] };

describe("ChatPermissionCard (AC-3)", () => {
  // @covers FR-01.86
  it("shows what is asked and sends Deny and Allow with the item id", () => {
    const onDecide = vi.fn();
    render(<ChatPermissionCard item={perm({ description: "Create a file" })} ready onDecide={onDecide} />);
    expect(screen.getByTestId("chat-permission-preview")).toHaveTextContent("a/hello.txt");
    expect(screen.getByText("Create a file")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("chat-permission-allow"));
    fireEvent.click(screen.getByTestId("chat-permission-deny"));
    expect(onDecide).toHaveBeenNthCalledWith(1, "req:1", "allow", false);
    expect(onDecide).toHaveBeenNthCalledWith(2, "req:1", "deny", false);
  });

  // @covers FR-01.86
  it("offers 'allow and accept edits for this session' only when the engine suggests it", () => {
    const onDecide = vi.fn();
    const { rerender } = render(<ChatPermissionCard item={perm()} ready onDecide={onDecide} />);
    expect(screen.queryByTestId("chat-permission-remember")).toBeNull();
    rerender(<ChatPermissionCard item={perm({ suggestions: [{ type: "setMode" }] })} ready onDecide={onDecide} />);
    fireEvent.click(screen.getByTestId("chat-permission-remember"));
    expect(onDecide).toHaveBeenCalledWith("req:1", "allow", true);
  });

  // @covers FR-01.86
  it("acts only after the current snapshot (E-5)", () => {
    render(<ChatPermissionCard item={perm()} ready={false} onDecide={() => undefined} />);
    expect(screen.getByTestId("chat-permission-allow")).toBeDisabled();
    expect(screen.getByTestId("chat-permission-deny")).toBeDisabled();
  });
});

describe("ChatQuestionCard (AC-4)", () => {
  // @covers FR-01.86
  it("single choice: a picked option is sent", () => {
    const onAnswer = vi.fn();
    render(<ChatQuestionCard item={ask([q1])} ready onAnswer={onAnswer} />);
    expect(screen.getByTestId("chat-question-send")).toBeDisabled();
    fireEvent.click(screen.getByText("Green"));
    fireEvent.click(screen.getByTestId("chat-question-send"));
    expect(onAnswer).toHaveBeenCalledWith("req:2", { "Which colour?": "Green" });
  });

  // @covers FR-01.86
  it("single choice: typed text replaces the picked option", () => {
    const onAnswer = vi.fn();
    render(<ChatQuestionCard item={ask([q1])} ready onAnswer={onAnswer} />);
    fireEvent.click(screen.getByText("Red"));
    fireEvent.change(screen.getByTestId("chat-question-other"), { target: { value: "Blue" } });
    fireEvent.click(screen.getByTestId("chat-question-send"));
    expect(onAnswer).toHaveBeenCalledWith("req:2", { "Which colour?": "Blue" });
  });

  // @covers FR-01.86
  it("multiple choice: the picks and the typed text are both sent; several questions in one card", () => {
    const onAnswer = vi.fn();
    render(<ChatQuestionCard item={ask([q1, q2])} ready onAnswer={onAnswer} />);
    const cards = screen.getAllByRole("group").filter((g) => g.tagName === "FIELDSET");
    fireEvent.click(within(cards[0]!).getByText("Red"));
    fireEvent.click(within(cards[1]!).getByText("Apple"));
    fireEvent.click(within(cards[1]!).getByText("Pear"));
    expect(screen.getByTestId("chat-question-send")).not.toBeDisabled();
    fireEvent.change(within(cards[1]!).getByTestId("chat-question-other"), { target: { value: "Plum" } });
    fireEvent.click(screen.getByTestId("chat-question-send"));
    expect(onAnswer).toHaveBeenCalledWith("req:2", { "Which colour?": "Red", "Which fruits?": "Apple, Pear, Plum" });
  });

  // @covers FR-01.86
  it("a free-text answer alone is enough, and a multi pick can be undone", () => {
    expect(answerOf(false, { chosen: [], other: "  x " })).toBe("x");
    expect(answerOf(true, { chosen: [], other: "" })).toBeNull();
    const onAnswer = vi.fn();
    render(<ChatQuestionCard item={ask([q2])} ready onAnswer={onAnswer} />);
    fireEvent.click(screen.getByText("Apple"));
    fireEvent.click(screen.getByText("Apple"));
    expect(screen.getByTestId("chat-question-send")).toBeDisabled();
  });
});

describe("ChatPlanCard (AC-4)", () => {
  // @covers FR-01.86
  it("Approve and Keep planning", () => {
    const onDecide = vi.fn();
    render(<ChatPlanCard item={{ kind: "plan", id: "req:3", plan: "1. do the thing", input: {}, state: "pending" }} ready onDecide={onDecide} />);
    expect(screen.getByText("do the thing")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("chat-plan-approve"));
    fireEvent.click(screen.getByTestId("chat-plan-keep"));
    expect(onDecide).toHaveBeenNthCalledWith(1, "req:3", "approve");
    expect(onDecide).toHaveBeenNthCalledWith(2, "req:3", "keep_planning");
  });
});

describe("decided requests are one muted line each", () => {
  // @covers FR-01.86
  it.each([
    [perm({ state: "allowed" }), "Allowed: Wrote hello.txt"],
    [perm({ state: "denied" }), "Denied: Wrote hello.txt"],
    [{ ...ask([q1]), state: "answered", answers: { "Which colour?": "Green" } } as Of<"question">, "Answered: Which colour? Green"],
    [{ kind: "plan", id: "p", plan: "x", input: {}, state: "approved" } as Of<"plan">, "Plan approved"],
    [{ kind: "plan", id: "p", plan: "x", input: {}, state: "rejected" } as Of<"plan">, "Kept planning"],
    [perm({ state: "expired" }), "A request expired before it was answered"],
  ])("decisionLine %#", (item, want) => {
    expect(decisionLine(item)).toBe(want);
  });
});

describe("ChatActivity (AC-2)", () => {
  const items: ChatItem[] = [
    { kind: "tool", id: "a", name: "Read", input: { file_path: "x/app.ts" }, status: "done", result: "contents" },
    { kind: "tool", id: "b", name: "Bash", input: { command: "npm test" }, status: "error", result: "boom" },
    perm({ id: "c", state: "denied" }),
  ];

  // @covers FR-01.86
  it("is closed by default, summarises, marks the failure and opens into its steps on activation", () => {
    render(<ChatActivity items={items} live={false} />);
    const line = screen.getByRole("button", { name: /Read 1 file, ran 1 command/ });
    expect(line).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("chat-step")).toBeNull();
    expect(screen.getByTestId("chat-activity")).toHaveAttribute("data-failed");
    fireEvent.click(line);
    expect(screen.getAllByTestId("chat-step")).toHaveLength(2);
    expect(screen.getByText("Read app.ts")).toBeInTheDocument();
    expect(screen.getByText("Denied: Wrote hello.txt")).toBeInTheDocument();
    expect(screen.getAllByTestId("chat-step")[1]).toHaveAttribute("data-status", "error");
  });

  // @covers FR-01.86
  it("is marked live while a step runs, and does not name the step: the status line does (R-7)", () => {
    render(<ChatActivity items={[{ kind: "tool", id: "x", name: "Bash", input: { command: "ls" }, status: "running" }]} live />);
    expect(screen.getByTestId("chat-activity")).toHaveAttribute("data-live");
    expect(screen.getByText("Working...")).toBeInTheDocument();
    expect(screen.queryByText(/ls/)).toBeNull();
  });
});

describe("a long headline is cut by CSS on one line, the full text stays the name (R-9)", () => {
  // @covers FR-01.86
  it("the headline carries the whole text and chat.css cuts it with an ellipsis", () => {
    const long = "Allowed: " + "Wrote ".repeat(30);
    render(<ChatActivity items={[{ kind: "permission", id: "p", toolName: "Bash", input: { command: long }, state: "allowed" }, { kind: "tool", id: "t", name: "Read", input: { file_path: "a.ts" }, status: "done" }]} live={false} />);
    const text = screen.getByTestId("chat-activity").querySelector(".chat-act-text")!;
    expect(text.textContent).toContain("Read 1 file");
    expect(text.getAttribute("title")).toBe(text.textContent);
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../styles/chat.css"), "utf8");
    const rule = css.split("\n").find((l) => l.startsWith(".chat-act-text {"))!;
    expect(rule).toContain("text-overflow: ellipsis");
    expect(rule).toContain("white-space: nowrap");
  });
});

describe("ChatActivity has no dot (FR-01.86 colours, AC 5, E-5)", () => {
  const running: ChatItem[] = [{ kind: "tool", id: "x", name: "Bash", input: { command: "ls" }, status: "running" }, { kind: "thinking", id: "k", text: "hm", done: false }];

  // @covers FR-01.86
  it("no dot leads the line or a step, but the chevron stays", () => {
    const { container } = render(<ChatActivity items={running} live />);
    fireEvent.click(screen.getByRole("button", { name: /Working/ }));
    expect(container.querySelector(".chat-dot, .chat-act-dot")).toBeNull();
    expect(container.querySelector(".chat-act-line > svg.chat-chev")).not.toBeNull();
  });

  // @covers FR-01.86
  it("a running group stays recognisable without motion: its word is ink, a failed one is error-coloured", () => {
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../styles/chat.css"), "utf8");
    expect(css).toMatch(/\.chat-group\[data-live\] \.chat-act-text \{ color: var\(--chat-ink\); \}/);
    expect(css).toMatch(/\.chat-group\[data-failed\] \.chat-act-text \{ color: var\(--chat-err\); \}/);
    expect(css).not.toMatch(/chat-dot/);
    render(<ChatActivity items={running} live />);
    expect(screen.getByTestId("chat-activity")).toHaveAttribute("data-live");
  });
});
