import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // The checkout fixtures drive a local browser stand-in and the keystore tests derive post-quantum
    // keys; on a busy host (load average 35-49 on 2026-11-15) 5 s per test was not enough and a
    // different handful timed out on every full run while each file passed alone.
    testTimeout: 20_000,
    hookTimeout: 20_000,
    // Inside `test`: at the top level of the config vitest ignored this block, so the include
    // list and the reporters below never applied and `test:coverage` measured with defaults.
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "json-summary"],
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.d.ts", "src/cli.ts"],
      // Measured on 25 December 2026: statements 67.2 %, branches 62.6 %, functions 72.2 %,
      // lines 71.2 %. A few points under that, so a change that drops coverage fails the run.
      thresholds: { statements: 64, branches: 59, functions: 69, lines: 68 },
    },
  },
});
