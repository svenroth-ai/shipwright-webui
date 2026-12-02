/*
 * TagChipsInput — chips on top of the forms' comma-separated tag string.
 * iterate-2026-12-02-board-task-state-search-triage-perf (GitHub #660).
 */
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { TagChipsInput, splitTagsRaw } from "./TagChipsInput";

function Harness({ initial = "", suggestions = [] as string[] }) {
  const [raw, setRaw] = useState(initial);
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <TagChipsInput value={raw} onChange={setRaw} suggestions={suggestions} testId="tags" />
      <output data-testid="raw">{raw}</output>
    </form>
  );
}

describe("splitTagsRaw", () => {
  // @covers FR-01.01
  it("everything before the last comma is a chip, the rest is the draft; dedupes + trims", () => {
    expect(splitTagsRaw("a, b ,a, dra")).toEqual({ chips: ["a", "b"], draft: "dra" });
    expect(splitTagsRaw("")).toEqual({ chips: [], draft: "" });
  });
});

describe("TagChipsInput", () => {
  // @covers FR-01.01
  it("Enter and comma commit a chip; Enter does not submit the surrounding form", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByTestId("tags");
    await user.type(input, "auth{Enter}");
    await user.type(input, "billing,");
    expect(screen.getAllByTestId("tag-chip").map((c) => c.textContent)).toEqual(["auth", "billing"]);
    expect((input as HTMLInputElement).value).toBe("");
  });

  // @covers FR-01.01
  it("a half-typed draft survives in the raw string (so the form's save parses it)", async () => {
    const user = userEvent.setup();
    render(<Harness initial="a, " />);
    await user.type(screen.getByTestId("tags"), "bee");
    expect(screen.getByTestId("raw").textContent).toBe("a, bee");
  });

  // @covers FR-01.01
  it("Backspace on an empty draft removes the last chip; the × button removes a chosen one", async () => {
    const user = userEvent.setup();
    render(<Harness initial="x, y, z, " />);
    const input = screen.getByTestId("tags");
    await user.click(input);
    await user.keyboard("{Backspace}");
    expect(screen.getAllByTestId("tag-chip").map((c) => c.textContent)).toEqual(["x", "y"]);
    await user.click(screen.getByRole("button", { name: "Remove tag x" }));
    expect(screen.getAllByTestId("tag-chip").map((c) => c.textContent)).toEqual(["y"]);
  });

  // @covers FR-01.01
  it("blur commits the draft; duplicates collapse; suggestions exclude chosen tags", async () => {
    const user = userEvent.setup();
    const { container } = render(<Harness initial="ui, " suggestions={["ui", "api"]} />);
    await user.type(screen.getByTestId("tags"), "ui");
    await user.tab();
    expect(screen.getAllByTestId("tag-chip")).toHaveLength(1);
    const options = [...container.querySelectorAll("datalist option")].map((o) => o.getAttribute("value"));
    expect(options).toEqual(["api"]);
  });
});
