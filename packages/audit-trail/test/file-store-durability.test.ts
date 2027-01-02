import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createFileEvidenceStore } from "../src/node.js";

const synced: string[] = [];

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    link: async (...args: Parameters<typeof actual.link>) => {
      if (String(args[1]).includes("failing-disk")) {
        throw Object.assign(new Error("i/o error"), { code: "EIO" });
      }
      return actual.link(...args);
    },
    open: async (...args: Parameters<typeof actual.open>) => {
      const handle = await actual.open(...args);
      return new Proxy(handle, {
        get: (target, property) => {
          if (property === "sync" && args[1] === "r") {
            return async () => {
              synced.push(String(args[0]));
              return target.sync();
            };
          }
          const value: unknown = Reflect.get(target, property);
          const bound: unknown = typeof value === "function" ? value.bind(target) : value;
          return bound;
        },
      });
    },
  };
});

describe("saving evidence in a folder that doesn't exist yet", () => {
  it("syncs every folder it creates, and the folder that holds the first of them", async () => {
    const base = await mkdtemp(join(tmpdir(), "tessellog-evidence-"));
    try {
      const root = join(base, "evidence", "agents");
      await (await createFileEvidenceStore({ root })).save("s-1", { sequence: 0, index: 0n, record: "{}", salt: "", attestation: "" });
      expect([...new Set(synced)].sort()).toEqual([base, join(base, "evidence"), root, join(root, "s-1")]);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});

describe("saving evidence on a disk that fails", () => {
  it("passes on a failure other than the event already being there", async () => {
    const root = await mkdtemp(join(tmpdir(), "tessellog-evidence-"));
    try {
      const saving = (await createFileEvidenceStore({ root })).save("failing-disk", { sequence: 0, index: 0n, record: "{}", salt: "", attestation: "" });
      await expect(saving).rejects.toMatchObject({ message: "i/o error", code: "EIO" });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
