import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const packages = fileURLToPath(new URL("./packages/", import.meta.url));

const onePackage = process.env["MUTATE_PACKAGE"];

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@tessellog\/([a-z-]+)\/node$/, replacement: `${packages}$1/src/node.ts` },
      { find: /^@tessellog\/appender\/driver$/, replacement: `${packages}appender/src/driver.ts` },
      { find: /^@tessellog\/([a-z-]+)\/internal$/, replacement: `${packages}$1/src/internal.ts` },
      { find: /^@tessellog\/([a-z-]+)\/experimental$/, replacement: `${packages}$1/src/experimental.ts` },
      { find: /^@tessellog\/([a-z-]+)$/, replacement: `${packages}$1/src/index.ts` },
    ],
  },
  test: {
    include: [`packages/${onePackage ?? "*"}/test/**/*.test.ts`],
  },
});
