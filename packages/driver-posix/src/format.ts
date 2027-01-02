import { join } from "node:path";
import { requireFormat } from "@tessellog/core/internal";
import type { LogFiles } from "./files.js";

export type FormatCheck = {
  readonly root: string;
  readonly kind: string;
  readonly path: string;
  readonly lock?: { readonly release: () => Promise<void> };
};

export const requirePosixFormat = (files: LogFiles, { root, kind, path, lock }: FormatCheck): Promise<void> =>
  requireFormat({
    kind,
    reads: 1,
    where: root,
    path: join(root, path),
    read: async () => {
      const marker = await files.read(path);
      return marker === undefined ? undefined : new TextDecoder().decode(marker);
    },
    write: (marker) => files.write(path, new TextEncoder().encode(marker)),
  }).catch(async (error: unknown) => {
    await lock?.release();
    throw error;
  });
