import { consistencyProofFromTiles } from "@tessellog/core";
import { subtreeConsistencyProofFromTiles } from "@tessellog/core/experimental";
import { bundleWidth, TILE_WIDTH_BIGINT } from "@tessellog/core/internal";
import { createMirrorClient, type MirrorClient, type MirrorSubmission } from "@tessellog/witness/experimental";
import { readBundleEntries } from "./bundling.js";
import type { LogDriver } from "./log-driver.js";
import type { EntryLayout } from "./layout.js";
import type { ResolvedAppenderOptions } from "./options.js";
import { requireTile } from "./tile-reading.js";

type MirroringSettings = NonNullable<ResolvedAppenderOptions["mirroring"]>;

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
    const index = start / TILE_WIDTH_BIGINT;
    const tileStart = index * TILE_WIDTH_BIGINT;
    const entries = await readBundleEntries(layout, (bundle) => driver.readEntryBundle(bundle), { index, width: bundleWidth(index, size) });
    return entries.slice(Number(start - tileStart), Number(end - tileStart));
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
