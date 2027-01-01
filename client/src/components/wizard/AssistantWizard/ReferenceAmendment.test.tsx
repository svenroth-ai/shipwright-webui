import { changeMenuOrInput } from "../../../test/changeMenuOrInput";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReferenceAmendment } from "./ReferenceAmendment";

afterEach(() => vi.unstubAllGlobals());

// @covers FR-01.84
it.each(["append","restore"])("previews and binds approval for %s to the selected file and revision", async mode => {
  const token = "a".repeat(64);
  const calls: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
    const request = JSON.parse(init.body);
    if (request.action === "documents") return Response.json({ documents:["ux-guide"] });
    calls.push(request);
    return Response.json({ target:"/guides/ux.md", before:"Forms", after:"Forms and labels", token, written:!!request.approval });
  }));
  render(<ReferenceAmendment revision={4} canAppend busy={false} setWriting={vi.fn()} />);
  fireEvent.click(screen.getByText("Update an external reference"));
  changeMenuOrInput(await screen.findByLabelText("Document"), { target: { value:"ux-guide" } });
  const preview = screen.getByText(mode === "restore" ? "Check for a backup" : "Preview research notes");
  fireEvent.click(preview);
  const q = { action:"reference", revision:4, name:"ux-guide", mode };
  fireEvent.click(await screen.findByText("Cancel"));
  expect(calls).toEqual([q]);
  expect(screen.queryByText(/Approve and/)).toBeNull();
  fireEvent.click(preview);
  fireEvent.click(await screen.findByText("Approve and " + mode));
  expect(await screen.findByText(/Reference updated/)).toBeVisible();
  expect(calls).toEqual([q, q, { ...q, approval:token }]);
});

// @covers FR-01.84
it("offers one explicit grant when no documents are available without requesting a write", async () => {
  const calls: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
    const q = JSON.parse(init.body);
    calls.push(q);
    return Response.json(q.action === "documents" ? { documents:[] } : { documents:["forms"], added:"forms" });
  }));
  render(<ReferenceAmendment revision={1} canAppend busy={false} setWriting={vi.fn()} />);
  fireEvent.click(screen.getByText("Update an external reference"));
  expect(await screen.findByText(/No external documents/)).toBeVisible();
  fireEvent.click(screen.getByText("Authorize one document"));
  changeMenuOrInput(screen.getByLabelText(/Full path/), { target:{ value:"/guides/forms.md" } });
  expect(calls).toEqual([{ action:"documents" }]);
  fireEvent.click(screen.getByText("Authorize this file"));
  expect(await screen.findByText("Preview research notes")).toBeVisible();
  expect(calls).toEqual([{ action:"documents" },{ action:"grantDocument", target:"/guides/forms.md", confirm:true }]);
});
