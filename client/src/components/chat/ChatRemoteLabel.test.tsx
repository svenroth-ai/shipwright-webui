/*
 * The label "from another device" on a message and on the three request cards (FR-01.86, AC 4, R-8).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { ChatFeed } from "./ChatFeed";
import { ChatPermissionCard } from "./ChatPermissionCard";
import { ChatPlanCard } from "./ChatPlanCard";
import { ChatQuestionCard } from "./ChatQuestionCard";
import type { ImagePreviews } from "./chatImages";

const previews = { urlFor: () => null } as unknown as ImagePreviews;
const feed = (items: ChatItem[]) => render(<ChatFeed items={items} running={false} ready active previews={previews} onAnswer={vi.fn()} onPlan={vi.fn()} />);

describe("from another device", () => {
  it("a remote user message carries the label, a local one does not", () => { // @covers FR-01.86
    feed([{ kind: "user", id: "a", text: "from the phone", ts: 1, remote: true }, { kind: "user", id: "b", text: "typed here", ts: 2 }]);
    const rows = screen.getAllByTestId("chat-user");
    expect(rows[0]).toHaveTextContent("from another device");
    expect(rows[0]).toHaveTextContent("from the phone");
    expect(rows[1]).not.toHaveTextContent("from another device");
  });

  it("a permission, a question and a plan raised in a remote turn carry the label, so nobody approves blind", () => { // @covers FR-01.86
    render(<ChatPermissionCard item={{ kind: "permission", id: "req:1", toolName: "Write", input: { file_path: "a.txt" }, state: "pending", remote: true }} ready onDecide={vi.fn()} />);
    expect(screen.getByTestId("chat-permission-card")).toHaveTextContent("from another device");
    render(<ChatQuestionCard item={{ kind: "question", id: "req:2", questions: [{ question: "Q?", options: [{ label: "A" }] }], state: "pending", remote: true }} ready onAnswer={vi.fn()} />);
    expect(screen.getByTestId("chat-question-card")).toHaveTextContent("from another device");
    render(<ChatPlanCard item={{ kind: "plan", id: "req:3", plan: "1. go", input: {}, state: "pending", remote: true }} ready onDecide={vi.fn()} />);
    expect(screen.getByTestId("chat-plan-card")).toHaveTextContent("from another device");
  });

  it("a request of a local turn has no label", () => { // @covers FR-01.86
    render(<ChatPermissionCard item={{ kind: "permission", id: "req:1", toolName: "Write", input: { file_path: "a.txt" }, state: "pending" }} ready onDecide={vi.fn()} />);
    expect(screen.getByTestId("chat-permission-card")).not.toHaveTextContent("from another device");
  });
});
