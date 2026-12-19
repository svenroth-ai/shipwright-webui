/*
 * ChatQuestionCard — state by position (FR-01.86, AC-4, R-12).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ChatQuestionCard } from "./ChatQuestionCard";

describe("two questions with the same text", () => {
  // @covers FR-01.86
  it("are picked independently and the card sends once both are answered", () => {
    const onAnswer = vi.fn();
    const q = (label: string) => ({ question: "Which colour?", options: [{ label: `${label}1` }, { label: `${label}2` }] });
    render(<ChatQuestionCard item={{ kind: "question", id: "req:1", questions: [q("a"), q("b")], state: "pending" }} ready onAnswer={onAnswer} />);
    const options = screen.getAllByTestId("chat-question-option");
    expect(options).toHaveLength(4);
    fireEvent.click(options[0]!);
    expect(options[0]).toHaveAttribute("aria-checked", "true");
    expect(options[2]).toHaveAttribute("aria-checked", "false"); // the second question is untouched
    expect(screen.getByTestId("chat-question-send")).toBeDisabled();
    fireEvent.click(options[3]!);
    expect(options[0]).toHaveAttribute("aria-checked", "true");
    expect(options[3]).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("chat-question-send")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("chat-question-send"));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer.mock.calls[0]![0]).toBe("req:1");
    expect(Object.keys(onAnswer.mock.calls[0]![1] as object)).toEqual(["Which colour?"]); // the wire keeps the text as key
  });
});

describe("roles and keys (C-6)", () => {
  const item = { kind: "question" as const, id: "req:2", state: "pending" as const, questions: [
    { question: "Which colour?", options: [{ label: "Red" }, { label: "Green" }, { label: "Blue" }] },
    { question: "Which extras?", multiSelect: true, options: [{ label: "A" }, { label: "B" }] },
  ] };

  // @covers FR-01.86
  it("the legend is the first child, a single choice is a radiogroup and a multiple choice a group, both named by the question", () => {
    render(<ChatQuestionCard item={item} ready onAnswer={vi.fn()} />);
    for (const fs of Array.from(document.querySelectorAll("fieldset"))) expect(fs.firstElementChild?.tagName).toBe("LEGEND");
    expect(screen.getByRole("radiogroup", { name: "Which colour?" })).toBeInTheDocument();
    expect(screen.getAllByRole("group", { name: "Which extras?" }).some((g) => g.tagName === "DIV" && g.getAttribute("role") === "group")).toBe(true); // the fieldset is a group too
  });

  // @covers FR-01.86
  it("arrow keys move between the options of a single-choice group and wrap; the group has one tab stop", () => {
    render(<ChatQuestionCard item={item} ready onAnswer={vi.fn()} />);
    const group = screen.getByRole("radiogroup", { name: "Which colour?" });
    const radios = () => Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]'));
    expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    fireEvent.keyDown(radios()[0]!, { key: "ArrowDown" });
    expect(radios().map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    expect(radios().map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
    fireEvent.keyDown(radios()[1]!, { key: "ArrowRight" });
    fireEvent.keyDown(radios()[2]!, { key: "ArrowDown" }); // wraps to the first
    expect(radios()[0]!.getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(radios()[0]!, { key: "ArrowUp" }); // wraps to the last
    expect(radios()[2]!.getAttribute("aria-checked")).toBe("true");
  });
});

