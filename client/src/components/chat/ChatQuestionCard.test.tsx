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
