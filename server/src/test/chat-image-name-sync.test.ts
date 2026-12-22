/*
 * Drift guard between the client's copy of the stored image name pattern (client/src/components/chat/chatImages.ts `STORED_NAME`)
 * and the server's `PASTED_IMAGE_NAME` (src/terminal/image-paste.ts). The page builds an image address only for a name the server
 * route would accept; the two patterns must stay the same text. Reads the client source as text (no cross-package import).
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { PASTED_IMAGE_NAME } from "../terminal/image-paste.js";

const here = dirname(fileURLToPath(import.meta.url));
const clientSource = readFileSync(resolve(here, "..", "..", "..", "client", "src", "components", "chat", "chatImages.ts"), "utf8");

describe("the stored image name pattern is the same on both sides", () => {
  // @covers FR-01.86
  it("the client's STORED_NAME is the server's PASTED_IMAGE_NAME", () => {
    const m = /const STORED_NAME = \/(.+)\/;/.exec(clientSource);
    expect(m, "STORED_NAME not found in chatImages.ts").not.toBeNull();
    expect(m![1]).toBe(PASTED_IMAGE_NAME.source);
  });
});
