import type { SequencedBatch, TreeState } from "./log-driver.js";

export interface ObjectStore {
  get(key: string): Promise<Uint8Array | undefined>;
  put(key: string, data: Uint8Array): Promise<void>;
  create(key: string, data: Uint8Array): Promise<boolean>;
  replace(key: string, data: Uint8Array, expected: Uint8Array | undefined): Promise<boolean>;
  delete(key: string): Promise<void>;
  deleteMany(keys: readonly string[]): Promise<void>;
  list(prefix: string): Promise<readonly string[]>;
}

export interface Coordinator {
  sequence(entries: readonly Uint8Array[]): Promise<bigint>;
  readSequenced(fromIndex: bigint): Promise<readonly SequencedBatch[]>;
  readTreeState(): Promise<TreeState>;
  advanceTreeState(expectedSize: bigint, next: TreeState): Promise<boolean>;
  forgetSequencedBefore(size: bigint): Promise<void>;
}

export interface Lease {
  renew(): Promise<void>;
  release(): Promise<void>;
}
