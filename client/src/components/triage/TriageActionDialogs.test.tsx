/** A late answer of an older Triage form never closes a newer one (FR-01.38). */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { entry } from "../../test/triageFixtures";
import { TriageActionDialogs } from "./TriageActionDialogs";
import { useTriageAction } from "./triageActionContext";

const forms = vi.hoisted(() => ({ closers: [] as (() => void)[] }));
vi.mock("./TriageDismissDialog", () => ({
  TriageDismissDialog: ({ request, onClose }: { request: { item: { id: string } }; onClose: () => void }) => {
    forms.closers.push(onClose);
    return <p>form for {request.item.id}</p>;
  },
}));

function Opener({ id }: { id: string }) {
  const open = useTriageAction();
  const { item } = entry("p1", { id });
  return <button onClick={() => open({ kind: "dismiss", projectId: "p1", item })}>open {id}</button>;
}

// @covers FR-01.38
describe("TriageActionDialogs", () => {
  it("keeps the newer form when the older one reports done", () => {
    render(
      <TriageActionDialogs>
        <Opener id="a" />
        <Opener id="b" />
      </TriageActionDialogs>,
    );
    fireEvent.click(screen.getByText("open a"));
    const closeA = forms.closers.at(-1)!;
    fireEvent.click(screen.getByText("open b"));
    act(() => closeA());
    expect(screen.getByText("form for b")).toBeTruthy();
    act(() => forms.closers.at(-1)!());
    expect(screen.queryByText("form for b")).toBeNull();
  });
});
