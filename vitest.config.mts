import { defineConfig } from "vitest/config"

export default defineConfig({
  oxc: {
    jsx: { runtime: "automatic" }
  },
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    // CanvasKit-backed suites run in plain Node; hook suites opt into jsdom
    // with a `// @vitest-environment jsdom` pragma.
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 30_000
  }
})
