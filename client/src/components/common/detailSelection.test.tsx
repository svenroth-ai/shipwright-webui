/* One entry's details at a time (FR-01.38): a late close never hits another entry. */
import { act, render } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { DetailProvider, useDetailHost, useDetailSelection, type DetailHostValue } from "./detailSelection";

let host: DetailHostValue | null = null;
const rows: Record<string, ReturnType<typeof useDetailSelection>> = {};

function Mounted() {
  const register = useDetailHost()?.register;
  useState(() => register?.());
  return null;
}

function Row({ id }: { id: string }) {
  host = useDetailHost();
  rows[id] = useDetailSelection(id);
  return rows[id].open ? <Mounted /> : null;
}

function Page() {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <DetailProvider selected={selected} onSelect={setSelected} panel={null}>
      <Row id="a" />
      <Row id="b" />
    </DetailProvider>
  );
}

// @covers FR-01.38
describe("detail selection", () => {
  it("a close saved while A was open leaves B open", () => {
    render(<Page />);
    act(() => rows.a.setOpen(true));
    const closeA = rows.a.setOpen;
    act(() => rows.b.setOpen(true));
    act(() => closeA(false));
    expect(host?.selected).toBe("b");
    act(() => rows.b.setOpen(false));
    expect(host?.selected).toBeNull();
  });
});
