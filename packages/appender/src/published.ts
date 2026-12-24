import { consistencyProofFromTiles, parseCheckpoint, verifyConsistency } from "@tessellog/core";
import type { LogDriver, TreeState } from "./driver.js";
import { requireTile } from "./tile-reading.js";

export const storedCheckpoint = async (driver: LogDriver, origin: string): Promise<TreeState | undefined> => {
  const stored = await driver.readCheckpoint();
  return stored === undefined ? undefined : treeOfCheckpoint(stored, origin);
};

export const treeOfCheckpoint = (stored: Uint8Array, origin: string): TreeState => {
  const text = new TextDecoder().decode(stored);
  const parsed = parseCheckpoint(text.slice(0, text.indexOf("\n\n") + 1));
  if (!parsed.ok) {
    throw new Error(`the stored checkpoint can't be read: ${parsed.error}`);
  }
  if (parsed.value.origin !== origin) {
    throw new Error(`the stored checkpoint is for ${parsed.value.origin}, not ${origin}`);
  }
  return { size: parsed.value.size, rootHash: parsed.value.rootHash };
};

const behind = (size: bigint, published: bigint): Error =>
  new Error(`the tree (size ${size}) is behind the published checkpoint (size ${published}): was storage restored from an older backup?`);

export const requireNotBehind = async (driver: LogDriver, origin: string): Promise<void> => {
  const published = await storedCheckpoint(driver, origin);
  const { size } = await driver.readTreeState();
  if (published !== undefined && size < published.size) {
    throw behind(size, published.size);
  }
};

export const requireConsistent = async (driver: LogDriver, published: TreeState, tree: TreeState): Promise<void> => {
  if (published.size === 0n) {
    return;
  }
  if (tree.size < published.size) {
    throw behind(tree.size, published.size);
  }
  const consistent = verifyConsistency({
    oldSize: published.size,
    newSize: tree.size,
    oldRoot: published.rootHash,
    newRoot: tree.rootHash,
    proof: await consistencyProofFromTiles({ oldSize: published.size, newSize: tree.size, readTile: requireTile(driver) }),
  });
  if (!consistent.ok) {
    throw new Error(
      `the tree at size ${tree.size} is not consistent with the last published checkpoint at size ${published.size}: ${consistent.error}. Has storage been altered?`,
    );
  }
};
