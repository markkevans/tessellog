import type { SequencedBatch, TreeState } from "./driver.js";

export interface ObjectStore {
  get(key: string): Promise<Uint8Array | undefined>;
  put(key: string, data: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
  deleteMany(keys: readonly string[]): Promise<void>;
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
