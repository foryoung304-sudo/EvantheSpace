import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  test: {
    include: [
      "tests/m1/**/*.test.ts",
      "tests/m2/**/*.test.ts",
      "tests/m3/**/*.test.ts",
      "tests/m4/**/*.test.ts",
      "tests/m5/**/*.test.ts",
    ],
    environment: "node",
    testTimeout: 60_000,
    maxWorkers: 3,
  },
});
