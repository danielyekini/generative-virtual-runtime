import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "packages/**/*.test.ts",
      "tools/browser/**/*.test.ts",
      "tools/benchmark/**/*.test.ts",
      "app/playground/src/**/*.test.ts",
      "app/studio-api/src/**/*.test.ts",
      "tools/native-reference/**/*.test.ts",
      "tools/native-generation/**/*.test.ts",
    ],
  },
});
