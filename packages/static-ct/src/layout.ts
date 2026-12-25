import type { EntryLayout } from "@tessellog/appender";
import { entriesPath, type BundleAddress } from "@tessellog/core";
import { ctIdentity, decodeTileLeaves, encodeTileLeaf, merkleTreeLeafHash, type CtEntry } from "./entries.js";

const STATIC_CT_MAX_ENTRY_BYTES = 256 * 1024;

const ENTRIES_PREFIX = "tile/entries/";

export const staticCtEntriesPath = (address: BundleAddress): string =>
  `tile/data/${entriesPath(address).slice(ENTRIES_PREFIX.length)}`;

export const encodeCtSubmission = (entry: CtEntry): Uint8Array => encodeTileLeaf(entry, 0n);

const problemWith = (submission: Uint8Array): string | undefined => {
  const parsed = decodeTileLeaves(submission);
  if (!parsed.ok) {
    return `invalid static-CT submission: ${parsed.error}`;
  }
  const [only, ...rest] = parsed.value;
  if (only === undefined || rest.length > 0) {
    return "invalid static-CT submission: expected exactly one TileLeaf";
  }
  if (only.entry.certificate.length === 0) {
    return "invalid static-CT submission: empty certificate";
  }
  return only.entry.isPrecert && only.entry.precertificate.length === 0 ? "invalid static-CT submission: empty precertificate" : undefined;
};

const entryOf = (submission: Uint8Array): CtEntry => {
  const parsed = decodeTileLeaves(submission);
  const [first, ...rest] = parsed.ok ? parsed.value : [];
  if (first === undefined || rest.length > 0) {
    throw new Error("invalid static-CT submission");
  }
  return first.entry;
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
