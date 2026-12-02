import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["**/*.test.ts"],
    // Live tests (a real claude process) are collected only by vitest.live.config.ts (`npm run test:live`).
    exclude: [...configDefaults.exclude, "**/*.live.test.ts"],
    threads: true,
  },
});
