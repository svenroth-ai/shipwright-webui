// @covers FR-01.27
import { describe, it, expect } from "vitest";

import { ApiError } from "./externalApi";
import { formatUploadError } from "./actionsUpload";

describe("formatUploadError", () => {
  // @covers FR-01.27
  it("shows the server's message for a refused newer format version", () => {
    const err = new ApiError("unsupported_schema_version", 400, {
      error: "unsupported_schema_version",
      declared: 2,
      supportedMax: 1,
      message: "This actions file uses format version 2, which is newer than the version 1 this app understands. Nothing was saved.",
    });
    expect(formatUploadError(err)).toContain("newer than the version 1");
    expect(formatUploadError(err)).toContain("Nothing was saved");
  });

  // @covers FR-01.27
  it("falls back to a clear sentence when the server sent no message", () => {
    const err = new ApiError("unsupported_schema_version", 400, { error: "unsupported_schema_version" });
    expect(formatUploadError(err)).toMatch(/newer format version/);
  });
});
