import type { EntryLayout } from "@tessellog/appender";
import { entriesPath, type BundleAddress, type Result } from "@tessellog/core";
import { ctIdentity, decodeTileLeaves, encodeTileLeaf, merkleTreeLeafHash, type CtEntry } from "./entries.js";

const STATIC_CT_MAX_ENTRY_BYTES = 256 * 1024;

const ENTRIES_PREFIX = "tile/entries/";

export const staticCtEntriesPath = (address: BundleAddress): string =>
  `tile/data/${entriesPath(address).slice(ENTRIES_PREFIX.length)}`;

export const encodeCtSubmission = (entry: CtEntry): Uint8Array => encodeTileLeaf(entry, 0n);

const INVALID = "invalid static-CT submission";

const singleLeaf = (submission: Uint8Array): Result<CtEntry> => {
  const parsed = decodeTileLeaves(submission);
  if (!parsed.ok) {
    return parsed;
  }
  const [only, ...rest] = parsed.value;
  return only === undefined || rest.length > 0 ? { ok: false, error: "expected exactly one TileLeaf" } : { ok: true, value: only.entry };
};

const problemWith = (submission: Uint8Array): string | undefined => {
  const leaf = singleLeaf(submission);
  if (!leaf.ok) {
    return `${INVALID}: ${leaf.error}`;
  }
  if (leaf.value.certificate.length === 0) {
    return `${INVALID}: empty certificate`;
  }
  return leaf.value.isPrecert && leaf.value.precertificate.length === 0 ? `${INVALID}: empty precertificate` : undefined;
};

const entryOf = (submission: Uint8Array): CtEntry => {
  const leaf = singleLeaf(submission);
  if (!leaf.ok) {
    throw new Error(INVALID);
  }
  return leaf.value;
};

export const staticCtLayout: EntryLayout = {
  maxEntryBytes: STATIC_CT_MAX_ENTRY_BYTES,
  entriesPath: staticCtEntriesPath,
  leafHash: (submission, index) => merkleTreeLeafHash(entryOf(submission), index),
  encodeEntry: (submission, index) => encodeTileLeaf(entryOf(submission), index),
  decodeBundle: (bundle, firstIndex) => {
    const parsed = decodeTileLeaves(bundle);
    if (!parsed.ok) {
      return parsed;
    }
    const misplaced = parsed.value.findIndex(({ index }, i) => index !== firstIndex + BigInt(i));
    const leaf = parsed.value[misplaced];
    return leaf === undefined
      ? { ok: true, value: parsed.value.map(({ entry }) => encodeCtSubmission(entry)) }
      : { ok: false, error: `TileLeaf ${misplaced} carries leaf index ${leaf.index}, want ${firstIndex + BigInt(misplaced)}` };
  },
  identity: (submission) => ctIdentity(entryOf(submission)),
  validateEntry: problemWith,
};
