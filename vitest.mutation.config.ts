import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const packages = fileURLToPath(new URL("./packages/", import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@tessellog\/([a-z-]+)\/node$/, replacement: `${packages}$1/src/node.ts` },
      { find: /^@tessellog\/([a-z-]+)$/, replacement: `${packages}$1/src/index.ts` },
    ],
  },
  test: {
    include: [
      "packages/core/test/**/*.test.ts",
      "packages/client/test/**/*.test.ts",
      "packages/static-ct/test/**/*.test.ts",
      "packages/witness/test/**/*.test.ts",
      "packages/http/test/**/*.test.ts",
      "packages/appender/test/**/*.test.ts",
      "packages/driver-posix/test/**/*.test.ts",
      "packages/driver-cloudflare/test/**/*.test.ts",
      "packages/driver-aws/test/**/*.test.ts",
      "packages/signer-aws-kms/test/**/*.test.ts",
      "packages/driver-object-store/test/**/*.test.ts",
      "packages/driver-conformance/test/**/*.test.ts",
      "packages/audit-trail/test/**/*.test.ts",
      "packages/cli/test/**/*.test.ts",
    ],
  },
});
