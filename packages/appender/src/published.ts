import { consistencyProofFromTiles, openCheckpoint, parseCheckpoint, verifyConsistency, type NoteVerifier } from "@tessellog/core";
import type { LogDriver, TreeState } from "./driver.js";
import { requireTile } from "./tile-reading.js";

const treeOfCheckpoint = (stored: Uint8Array, origin: string): TreeState => {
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

export const openStoredCheckpoint = async (stored: Uint8Array, origin: string, logVerifier: NoteVerifier): Promise<TreeState> => {
  const tree = treeOfCheckpoint(stored, origin);
  const opened = await openCheckpoint({ message: stored, origin, logVerifier });
  if (!opened.ok) {
    throw new Error(`the stored checkpoint isn't signed by this log's key: ${opened.error}`);
  }
  return tree;
};

const behind = (size: bigint, published: bigint): Error =>
  new Error(`the tree (size ${size}) is behind the published checkpoint (size ${published}): was storage restored from an older backup?`);

export const requireNotBehind = async (driver: LogDriver, origin: string, logVerifier: NoteVerifier): Promise<void> => {
  const stored = await driver.readCheckpoint();
  const published = stored === undefined ? undefined : await openStoredCheckpoint(stored, origin, logVerifier);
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
