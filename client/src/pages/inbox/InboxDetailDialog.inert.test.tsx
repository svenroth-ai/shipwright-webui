/* The details of a 2.0 question in the Inbox: its wording is shown, nothing is drawn or loaded. Invented text. */
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { InboxDetailDialog } from "./InboxDetailDialog";
import { inboxRowModel } from "./inboxRowModel";
import type { SwQuestionInboxItem } from "../../lib/inboxItemTypes";

vi.mock("../../components/external/SmartViewer/MermaidRenderer", () => ({ MermaidRenderer: () => <div data-testid="drawn" /> }));

describe("the details of a 2.0 question", () => {
  it("shows a diagram of the wording as code and an image as a link", () => {
    const item: SwQuestionInboxItem = {
      kind: "sw_question", taskId: "swq:p:change:one", sessionUuid: "u", taskTitle: "one", projectId: "p", refId: "one", title: "t",
      text: '```mermaid\nflowchart TD\n A@{ img: "https://example.invalid/x" }\n```\n\n![a chart](https://example.invalid/pixel.png)',
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <InboxDetailDialog open onOpenChange={() => undefined} item={item} itemKey="k" model={inboxRowModel(item)} task={undefined} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const text = screen.getByTestId("inbox-question-text-k");
    expect(text.querySelector("code.language-mermaid")).toHaveTextContent("flowchart TD");
    expect(text.querySelector("img")).toBeNull();
    expect(screen.queryByTestId("drawn")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "a chart" })).toHaveAttribute("href", "https://example.invalid/pixel.png");
  });
});
