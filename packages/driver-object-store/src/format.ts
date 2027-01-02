import type { ObjectStore } from "@tessellog/appender/internal";
import { requireFormat } from "@tessellog/core/internal";
import { writeOnce } from "./driver.js";

const FORMAT_KEY = ".state/format";

export const requireLogFormat = (objects: ObjectStore, where: string): Promise<void> =>
  requireFormat({
    kind: "log",
    reads: 1,
    where,
    path: FORMAT_KEY,
    read: async () => {
      const marker = await objects.get(FORMAT_KEY);
      return marker === undefined ? undefined : new TextDecoder().decode(marker);
    },
    write: (marker) => writeOnce(objects, FORMAT_KEY, new TextEncoder().encode(marker)),
  });
