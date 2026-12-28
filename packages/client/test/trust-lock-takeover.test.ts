import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createFileCheckpointStore } from "../src/node.js";

const claims: { afterClaim: () => Promise<void> } = { afterClaim: async () => undefined };

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      const handle = await actual.open(...args);
      if (String(args[0]).endsWith(".takeover")) {
        await claims.afterClaim();
      }
      return handle;
    },
  };
});

describe("taking over a trust store lock left behind by a crash", () => {
  it("leaves the lock alone when another process took it over while this one was claiming it", async () => {
    const folder = await mkdtemp(join(tmpdir(), "tessellog-trust-"));
    try {
      const path = join(folder, "trusted");
      const lock = `${path}.lock`;
      await writeFile(lock, "");
      const longAgo = new Date(Date.now() - 60_000);
      await utimes(lock, longAgo, longAgo);
      claims.afterClaim = () => writeFile(lock, "rival");
      await expect(createFileCheckpointStore({ path }).save("example.com/log\n1\nAAAA\n\n", undefined)).rejects.toEqual(
        new Error(`the trust store ${path} is locked by another process: remove ${lock} if none is running`),
      );
      expect(await readFile(lock, "utf8")).toBe("rival");
    } finally {
      claims.afterClaim = async () => undefined;
      await rm(folder, { recursive: true, force: true });
    }
  });
});
