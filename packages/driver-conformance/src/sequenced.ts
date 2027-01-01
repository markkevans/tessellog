import type { SequencedBatch } from "@tessellog/appender/driver";

export type IndexedEntry = { readonly index: bigint; readonly entry: Uint8Array };

export const indexedFrom = (batches: readonly SequencedBatch[], fromIndex: bigint): readonly IndexedEntry[] =>
  batches
    .flatMap(({ firstIndex, entries }) => entries.map((entry, i) => ({ index: firstIndex + BigInt(i), entry })))
    .filter(({ index }) => index >= fromIndex);

export const indexedEntries = (first: bigint, entries: readonly Uint8Array[]): readonly IndexedEntry[] =>
  entries.map((entry, i) => ({ index: first + BigInt(i), entry }));
