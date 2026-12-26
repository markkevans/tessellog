import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, ".stryker-tmp/**", ".claude/**"],
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**", "examples/*/src/**", "scripts/*/src/**", "docs/verifier/**/*.ts"],
      exclude: ["packages/driver-conformance/**"],
      thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 },
    },
  },
});
