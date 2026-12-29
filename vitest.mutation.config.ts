import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const packages = fileURLToPath(new URL("./packages/", import.meta.url));

const MUTATED = [
  "core",
  "client",
  "static-ct",
  "witness",
  "http",
  "appender",
  "driver-posix",
  "driver-cloudflare",
  "driver-aws",
  "signer-aws-kms",
  "driver-object-store",
  "audit-trail",
  "cli",
];

const onePackage = process.env["MUTATE_PACKAGE"];

if (onePackage !== undefined && !MUTATED.includes(onePackage)) {
  throw new Error(`MUTATE_PACKAGE must be one of ${MUTATED.join(", ")}, not ${onePackage}`);
}

const testsOf = (name: string): string => `packages/${name}/test/**/*.test.ts`;

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@tessellog\/([a-z-]+)\/node$/, replacement: `${packages}$1/src/node.ts` },
      { find: /^@tessellog\/([a-z-]+)$/, replacement: `${packages}$1/src/index.ts` },
    ],
  },
  test: {
    include: onePackage === undefined ? [...MUTATED, "driver-conformance"].map(testsOf) : [testsOf(onePackage)],
  },
});
