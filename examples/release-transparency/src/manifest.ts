import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { Result } from "@tessellog/core";

export const MANIFEST_FORMAT = "tessellog.example/release/v1";

export type ReleaseArtifact = {
  readonly name: string;
  readonly sha256: string;
  readonly size: number;
};

export type ReleaseManifest = {
  readonly project: string;
  readonly version: string;
  readonly artifacts: readonly ReleaseArtifact[];
};

const PROJECT = /^[A-Za-z0-9][A-Za-z0-9._\/-]*$/;
const VERSION = /^[A-Za-z0-9][A-Za-z0-9.+-]*$/;
const ARTIFACT_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const PROJECT_LINE = /^project (\S+)$/;
const VERSION_LINE = /^version (\S+)$/;
const ARTIFACT_LINE = /^artifact ([0-9a-f]{64}) ([0-9]+) (\S+)$/;

export const describeArtifact = (name: string, bytes: Uint8Array): ReleaseArtifact => ({
  name,
  sha256: bytesToHex(sha256(bytes)),
  size: bytes.length,
});

const checkArtifact = ({ name, sha256: digest, size }: ReleaseArtifact): void => {
  if (!ARTIFACT_NAME.test(name)) {
    throw new RangeError(`invalid artifact name ${JSON.stringify(name)}`);
  }
  if (!SHA256_HEX.test(digest)) {
    throw new RangeError(`invalid SHA-256 for ${name}`);
  }
  if (!Number.isSafeInteger(size) || size < 0) {
    throw new RangeError(`invalid size for ${name}`);
  }
};

export const formatManifest = ({ project, version, artifacts }: ReleaseManifest): string => {
  if (!PROJECT.test(project)) {
    throw new RangeError(`invalid project ${JSON.stringify(project)}`);
  }
  if (!VERSION.test(version)) {
    throw new RangeError(`invalid version ${JSON.stringify(version)}`);
  }
  if (artifacts.length === 0) {
    throw new RangeError("a release needs at least one artifact");
  }
  artifacts.forEach(checkArtifact);
  const sorted = [...artifacts].sort((a, b) => (a.name < b.name ? -1 : 1));
  const repeated = sorted.find((artifact, i) => sorted[i + 1]?.name === artifact.name);
  if (repeated !== undefined) {
    throw new RangeError(`artifact ${repeated.name} is listed twice`);
  }
  const lines = [
    MANIFEST_FORMAT,
    `project ${project}`,
    `version ${version}`,
    ...sorted.map(({ name, sha256: digest, size }) => `artifact ${digest} ${size} ${name}`),
  ];
  return lines.map((line) => `${line}\n`).join("");
};

const parseArtifact = (line: string): ReleaseArtifact | undefined => {
  const [, digest = "", size = "", name = ""] = ARTIFACT_LINE.exec(line) ?? [];
  return digest === "" ? undefined : { name, sha256: digest, size: Number(size) };
};

const canonical = (manifest: ReleaseManifest, text: string): Result<ReleaseManifest> => {
  try {
    return formatManifest(manifest) === text
      ? { ok: true, value: manifest }
      : { ok: false, error: "release manifest is not in the canonical form" };
  } catch (error) {
    return { ok: false, error: `release manifest is not in the canonical form: ${String(error).replace(/^RangeError: /, "")}` };
  }
};

export const parseManifest = (text: string): Result<ReleaseManifest> => {
  const [header, projectLine = "", versionLine = "", ...rest] = text.split("\n");
  if (header !== MANIFEST_FORMAT) {
    return { ok: false, error: `release manifest is not a ${MANIFEST_FORMAT} manifest` };
  }
  const project = PROJECT_LINE.exec(projectLine)?.[1];
  const version = VERSION_LINE.exec(versionLine)?.[1];
  if (project === undefined || version === undefined) {
    return { ok: false, error: "release manifest must name a project, then a version" };
  }
  const artifactLines = rest.at(-1) === "" ? rest.slice(0, -1) : rest;
  const artifacts = artifactLines.map(parseArtifact);
  const listed = artifacts.flatMap((artifact) => (artifact === undefined ? [] : [artifact]));
  if (listed.length !== artifacts.length) {
    return { ok: false, error: "release manifest has a malformed artifact line" };
  }
  return canonical({ project, version, artifacts: listed }, text);
};
