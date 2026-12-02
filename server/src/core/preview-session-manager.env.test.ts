import { describe, expect, it } from "vitest";

import { sanitizeEnv } from "./preview-session-manager.js";

// @covers FR-01.17
describe("sanitizeEnv", () => {
  it("drops the WebUI server's own listen settings (PORT, VITE_PORT, HONO_HOST) and its SHIPWRIGHT_ / CLAUDE_ variables; everything else passes", () => {
    const out = sanitizeEnv({ PORT: "3000", VITE_PORT: "5173", HONO_HOST: "0.0.0.0", port: "1", SHIPWRIGHT_TOKEN: "x", CLAUDE_CODE_X: "y", PATH: "/bin", NODE_ENV: "development", VITE_API_URL: "u" });
    expect(Object.keys(out).sort()).toEqual(["NODE_ENV", "PATH", "VITE_API_URL"]);
  });
});
