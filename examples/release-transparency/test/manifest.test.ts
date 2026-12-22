import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { describeArtifact, formatManifest, parseManifest, type ReleaseManifest } from "../src/index.js";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const sha256Hex = (text: string): string => createHash("sha256").update(text).digest("hex");

const TARBALL = "widget 1.2.0 source";
const BINARY = "widget 1.2.0 for linux";

const aManifest = (overrides?: Partial<ReleaseManifest>): ReleaseManifest => ({
  project: "example.com/widget",
  version: "1.2.0",
  artifacts: [
    describeArtifact("widget-1.2.0.tar.gz", bytes(TARBALL)),
    describeArtifact("widget-1.2.0-linux-amd64", bytes(BINARY)),
  ],
  ...overrides,
});

const MANIFEST_TEXT = [
  "tessellog.example/release/v1",
  "project example.com/widget",
  "version 1.2.0",
  `artifact ${sha256Hex(BINARY)} ${BINARY.length} widget-1.2.0-linux-amd64`,
  `artifact ${sha256Hex(TARBALL)} ${TARBALL.length} widget-1.2.0.tar.gz`,
  "",
].join("\n");

describe("describing an artifact", () => {
  it("records its name, SHA-256 and size", () => {
    expect(describeArtifact("widget-1.2.0.tar.gz", bytes(TARBALL))).toEqual({
      name: "widget-1.2.0.tar.gz",
      sha256: sha256Hex(TARBALL),
      size: TARBALL.length,
    });
  });
});

describe("writing release manifests", () => {
  it("writes one line per artifact, sorted by name", () => {
    expect(formatManifest(aManifest())).toBe(MANIFEST_TEXT);
  });

  it.each<[string, Partial<ReleaseManifest>, string]>([
    ["a project with a space", { project: "example widget" }, 'invalid project "example widget"'],
    ["an empty version", { version: "" }, 'invalid version ""'],
    ["no artifacts", { artifacts: [] }, "a release needs at least one artifact"],
    [
      "an artifact name with a slash",
      { artifacts: [{ name: "bin/widget", sha256: sha256Hex(BINARY), size: 1 }] },
      'invalid artifact name "bin/widget"',
    ],
    [
      "a SHA-256 that is not 64 hex digits",
      { artifacts: [{ name: "widget", sha256: "abc", size: 1 }] },
      "invalid SHA-256 for widget",
    ],
    [
      "a size that is not a whole number",
      { artifacts: [{ name: "widget", sha256: sha256Hex(BINARY), size: 1.5 }] },
      "invalid size for widget",
    ],
    [
      "a negative size",
      { artifacts: [{ name: "widget", sha256: sha256Hex(BINARY), size: -1 }] },
      "invalid size for widget",
    ],
    [
      "two artifacts with the same name",
      { artifacts: [describeArtifact("widget", bytes("a")), describeArtifact("widget", bytes("b"))] },
      "artifact widget is listed twice",
    ],
  ])("refuses %s", (_, overrides, message) => {
    expect(() => formatManifest(aManifest(overrides))).toThrow(new RangeError(message));
  });
});

describe("parsing release manifests from the log", () => {
  it("reads back what it wrote", () => {
    expect(parseManifest(MANIFEST_TEXT)).toEqual({
      ok: true,
      value: { ...aManifest(), artifacts: [...aManifest().artifacts].reverse() },
    });
  });

  const lines = MANIFEST_TEXT.split("\n");
  const withLines = (...replaced: readonly string[]): string => replaced.join("\n");

  it.each([
    ["another format", withLines("example/other/v1", ...lines.slice(1)), "release manifest is not a tessellog.example/release/v1 manifest"],
    ["no project line", withLines(lines[0] ?? "", ...lines.slice(2)), "release manifest must name a project, then a version"],
    ["no version line", withLines(...lines.slice(0, 2), ...lines.slice(3)), "release manifest must name a project, then a version"],
    ["a malformed artifact line", withLines(...lines.slice(0, 3), "artifact nonsense", ""), "release manifest has a malformed artifact line"],
    [
      "no artifacts",
      withLines(...lines.slice(0, 3), ""),
      "release manifest is not in the canonical form: a release needs at least one artifact",
    ],
    [
      "artifacts out of order",
      withLines(...lines.slice(0, 3), lines[4] ?? "", lines[3] ?? "", ""),
      "release manifest is not in the canonical form",
    ],
    ["a missing final newline", MANIFEST_TEXT.slice(0, -1), "release manifest is not in the canonical form"],
    [
      "a size with a leading zero",
      MANIFEST_TEXT.replace(` ${BINARY.length} `, ` 0${BINARY.length} `),
      "release manifest is not in the canonical form",
    ],
  ])("refuses %s", (_, text, error) => {
    expect(parseManifest(text)).toEqual({ ok: false, error });
  });
});
