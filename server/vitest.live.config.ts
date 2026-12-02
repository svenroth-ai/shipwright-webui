import { configDefaults, defineConfig } from "vitest/config";

// The live tests only (scripts/live-test-manifest.ts): files that start a real claude process and
// are gated again inside the file by SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS=1. Never used by CI.
export default defineConfig({
  test: {
    include: ["**/*.live.test.ts"],
    exclude: configDefaults.exclude,
    fileParallelism: false,
  },
});
