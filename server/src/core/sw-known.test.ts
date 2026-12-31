/* What "Resume" may be judged on at once. Invented ids. */
import { describe, expect, it } from "vitest";

import { swKnownChange } from "./sw-known.js";

const one = { id: "one", run_active: false };
const status = (kept: boolean) => ({ read: () => ({ status: { schema_version: 1, changes: [one] }, error: null }) as never, kept: () => kept });

// @covers FR-01.01
describe("the change an early answer is judged on", () => {
  it("is not one kept from before the server start: a read is waited for", () => {
    const detail = { ...one, next_step: "plan" } as never;
    expect(swKnownChange(status(true), { peek: () => detail, kept: () => true }, "/p", "one", false)).toBeNull();
    expect(swKnownChange(status(true), {}, "/p", "one", true)).toBeNull();
    expect(swKnownChange(status(false), { peek: () => detail, kept: () => true }, "/p", "one", false)).toEqual(one);
    expect(swKnownChange(status(true), { peek: () => detail, kept: () => false }, "/p", "one", false)).toEqual(detail);
    expect(swKnownChange(status(false), {}, "/p", "one", true)).toEqual(one);
  });
});
