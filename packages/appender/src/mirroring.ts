import { consistencyProofFromTiles, subtreeConsistencyProofFromTiles, TILE_WIDTH_BIGINT as WIDTH, type NoteVerifier } from "@tessellog/core";
import { createMirrorClient, type MirrorClient, type MirrorSubmission } from "@tessellog/witness";
import type { LogDriver } from "./driver.js";
import type { EntryLayout } from "./layout.js";
import { requireTile } from "./tile-reading.js";

export type MirroringSettings = {
  readonly mirrors: readonly { readonly url: string; readonly verifier: NoteVerifier }[];
  readonly fetch?: typeof fetch | undefined;
};

export type Mirroring = {
  readonly published: (checkpoint: string, size: bigint) => void;
  readonly stop: () => Promise<void>;
};

type Publication = { readonly checkpoint: string; readonly size: bigint };

const submissionFor = (driver: LogDriver, layout: EntryLayout, { checkpoint, size }: Publication): MirrorSubmission => ({
  checkpoint,
  size,
  proof: (oldSize) => consistencyProofFromTiles({ oldSize, newSize: size, readTile: requireTile(driver) }),
  subtreeProof: (start, end) => subtreeConsistencyProofFromTiles({ start, end, treeSize: size, readTile: requireTile(driver) }),
  entries: async (start, end) => {
    const index = start / WIDTH;
    const tileStart = index * WIDTH;
    const address = { index, width: Number(size - tileStart < WIDTH ? size - tileStart : WIDTH) };
    const bundle = await driver.readEntryBundle(address);
    if (bundle === undefined) {
      throw new Error(`missing entry bundle ${layout.entriesPath(address)}`);
    }
    const decoded = layout.decodeBundle(bundle, tileStart);
    if (!decoded.ok) {
      throw new Error(`cannot read entry bundle ${layout.entriesPath(address)}: ${decoded.error}`);
    }
    return decoded.value.slice(Number(start - tileStart), Number(end - tileStart));
  },
});

export const startMirroring = ({
  settings,
  driver,
  layout,
  onError,
}: {
  readonly settings: MirroringSettings;
  readonly driver: LogDriver;
  readonly layout: EntryLayout;
  readonly onError: (error: unknown) => void;
}): Mirroring => {
  const controller = new AbortController();
  const pushers = settings.mirrors.map(({ url, verifier }) => {
    const client: MirrorClient = createMirrorClient({ url, verifier, fetch: settings.fetch });
    let queued: Publication | undefined;
    let running: Promise<void> | undefined;
    const push = async (publication: Publication): Promise<void> => {
      const result = await client.mirror(submissionFor(driver, layout, publication), { signal: controller.signal });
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
    published: (checkpoint, size) => {
      pushers.forEach((pusher) => pusher.published({ checkpoint, size }));
    },
    stop: async () => {
      controller.abort();
      await Promise.all(pushers.map((pusher) => pusher.idle()));
    },
  };
};
