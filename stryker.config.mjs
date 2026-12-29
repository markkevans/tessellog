const BREAK_BELOW = {
  core: 96,
  client: 92,
  "static-ct": 97,
  witness: 90,
  http: 93,
  appender: 89,
  "driver-posix": 89,
  "driver-cloudflare": 98,
  "driver-aws": 91,
  "signer-aws-kms": 99,
  "driver-object-store": 93,
  "audit-trail": 92,
  cli: 91,
};

const onePackage = process.env["MUTATE_PACKAGE"];

if (onePackage !== undefined && !(onePackage in BREAK_BELOW)) {
  throw new Error(`MUTATE_PACKAGE must be one of ${Object.keys(BREAK_BELOW).join(", ")}, not ${onePackage}`);
}

const sourcesOf = (name) => `packages/${name}/src/**/*.ts`;

const dashboardKey = process.env["STRYKER_DASHBOARD_API_KEY"] ?? "";

const toDashboard =
  onePackage !== undefined && dashboardKey !== ""
    ? {
        dashboard: { project: "github.com/markkevans/tessellog", version: process.env["GITHUB_REF_NAME"] ?? "main", module: onePackage },
      }
    : {};

export default {
  testRunner: "vitest",
  plugins: ["@stryker-mutator/vitest-runner"],
  coverageAnalysis: "perTest",
  mutate: [
    ...(onePackage === undefined ? Object.keys(BREAK_BELOW) : [onePackage]).map(sourcesOf),
    "!packages/*/src/index.ts",
    "!packages/*/src/node.ts",
  ],
  ...(onePackage === undefined ? {} : { thresholds: { high: 95, low: 90, break: BREAK_BELOW[onePackage] ?? 100 } }),
  reporters: ["clear-text", "progress", "html", "json", ...(Object.keys(toDashboard).length === 0 ? [] : ["dashboard"])],
  ...toDashboard,
  htmlReporter: { fileName: "reports/mutation/index.html" },
  jsonReporter: { fileName: "reports/mutation/mutation.json" },
  tempDirName: ".stryker-tmp",
  concurrency: 4,
  timeoutMS: 30000,
  vitest: { configFile: "vitest.mutation.config.ts" },
};
