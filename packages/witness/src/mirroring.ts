import {
  consistencyProofFromTiles,
  decodeBundle,
  entriesPath,
  tilePath,
  type BundleAddress,
  type NoteVerifier,
  type TileAddress,
} from "@tessellog/core";
import { subtreeConsistencyProofFromTiles } from "@tessellog/core/experimental";
import { bundleWidth, TILE_WIDTH_BIGINT } from "@tessellog/core/internal";
import { createMirrorClient, type MirrorSubmission } from "./mirror-client.js";

export type MirroredFiles = {
  readonly readTile: (address: TileAddress) => Promise<Uint8Array | undefined>;
  readonly readEntryBundle: (address: BundleAddress) => Promise<Uint8Array | undefined>;
};

export type Publication = {
  readonly checkpoint: Uint8Array;
  readonly size: bigint;
};

export type MirroringOptions = {
  readonly mirrors: readonly { readonly url: string; readonly verifier: NoteVerifier }[];
  readonly files: MirroredFiles;
  readonly fetch?: typeof fetch;
  readonly onError?: (error: unknown) => void;
};

export type Mirroring = {
  readonly published: (publication: Publication) => void;
  readonly stop: () => Promise<void>;
};

const requireTile =
  (files: MirroredFiles) =>
  async (address: TileAddress): Promise<Uint8Array> => {
    const tile = await files.readTile(address);
    if (tile === undefined) {
      throw new Error(`missing tile ${tilePath(address)}`);
    }
    return tile;
  };

const readEntries = async (files: MirroredFiles, address: BundleAddress): Promise<readonly Uint8Array[]> => {
  const path = entriesPath(address);
  const stored = await files.readEntryBundle(address);
  if (stored === undefined) {
    throw new Error(`missing entry bundle ${path}`);
  }
  const decoded = decodeBundle(stored);
  if (!decoded.ok) {
    throw new Error(`corrupt entry bundle ${path}: ${decoded.error}`);
  }
  if (decoded.value.length !== address.width) {
    throw new Error(`the stored entry bundle ${path} holds ${decoded.value.length} entries, not ${address.width}: has storage been altered?`);
  }
  return decoded.value;
};

const submissionFor = (files: MirroredFiles, { checkpoint, size }: Publication): MirrorSubmission => ({
  checkpoint: new TextDecoder().decode(checkpoint),
  size,
  proof: (oldSize) => consistencyProofFromTiles({ oldSize, newSize: size, readTile: requireTile(files) }),
  subtreeProof: (start, end) => subtreeConsistencyProofFromTiles({ start, end, treeSize: size, readTile: requireTile(files) }),
  entries: async (start, end) => {
    const index = start / TILE_WIDTH_BIGINT;
    const tileStart = index * TILE_WIDTH_BIGINT;
    const entries = await readEntries(files, { index, width: bundleWidth(index, size) });
    return entries.slice(Number(start - tileStart), Number(end - tileStart));
  },
});

export const startMirroring = ({ mirrors, files, fetch, onError = console.error }: MirroringOptions): Mirroring => {
  const controller = new AbortController();
  const pushers = mirrors.map(({ url, verifier }) => {
    const client = createMirrorClient({ url, verifier, fetch });
    let queued: Publication | undefined;
    let running: Promise<void> | undefined;
    const push = async (publication: Publication): Promise<void> => {
      const result = await client.mirror(submissionFor(files, publication), { signal: controller.signal });
      if (!result.ok) {
        throw new Error(result.error);
      }
    };
    const drain = async (): Promise<void> => {
      const next = queued;
      queued = undefined;
      if (next === undefined || controller.signal.aborted) {
        running = undefined;
        return;
      }
      await push(next).catch((error: unknown) => {
        if (!controller.signal.aborted) {
          onError(error);
        }
      });
      await drain();
    };
    return {
      published: (publication: Publication): void => {
        queued = publication;
        running ??= drain();
      },
      idle: (): Promise<void> => running ?? Promise.resolve(),
    };
  });
  return {
    published: (publication) => {
      pushers.forEach((pusher) => pusher.published(publication));
    },
    stop: async () => {
      controller.abort();
      await Promise.all(pushers.map((pusher) => pusher.idle()));
    },
  };
};
