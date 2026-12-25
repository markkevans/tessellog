import { concatBytes } from "@noble/hashes/utils.js";
import { formatCheckpoint, leafHash, rootHash, signNote, type TileAddress } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { createLogClient, createMemoryCheckpointStore, createMonitor, type CheckpointStore, type LogFetcher } from "../src/index.js";
import { LOG_KEY_NAME, logSigner, logVerifier } from "./fixtures/keys.js";

const leaves = (labels: readonly string[]): readonly Uint8Array[] => labels.map((label) => leafHash(new TextEncoder().encode(label)));
const honest = leaves(Array.from({ length: 20 }, (_, i) => `entry ${i}`));
const fork = [...honest.slice(0, 10), ...leaves(Array.from({ length: 5 }, (_, i) => `forged ${i + 10}`))];

const signed = async (hashes: readonly Uint8Array[], size: number): Promise<Uint8Array> => {
  const text = formatCheckpoint({ origin: LOG_KEY_NAME, size: BigInt(size), rootHash: rootHash(hashes.slice(0, size)), extensions: [] });
  const note = await signNote({ text, signers: [logSigner()] });
  if (!note.ok) throw new Error(note.error);
  return new TextEncoder().encode(note.value);
};

describe("two concurrent checks sharing a trust store", () => {
  it("never lets the trust store go back to a smaller checkpoint", async () => {
    const c5 = await signed(honest, 5);
    const checkpoints = [await signed(honest, 10), await signed(honest, 20), await signed(fork, 15)];
    const gate: { open?: () => void } = {};
    const opened = new Promise<void>((resolve) => {
      gate.open = resolve;
    });
    const reads = { count: 0 };
    const fetcher: LogFetcher = {
      readCheckpoint: async () => checkpoints[reads.count++],
      readTile: async ({ level, width }: TileAddress) => {
        if (level !== 0) return undefined;
        if (width === 10) await opened;
        const source = width === 15 ? fork : honest;
        return concatBytes(...source.slice(0, width));
      },
      readEntryBundle: async () => undefined,
    };
    const trustStore = createMemoryCheckpointStore(new TextDecoder().decode(c5));
    const client = createLogClient({ fetcher, logVerifier: logVerifier(), trustStore });

    const slow = client.latestCheckpoint();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const fast = await client.latestCheckpoint();
    expect(fast.ok && fast.value.checkpoint.size).toBe(20n);
    gate.open?.();
    await slow;

    const forked = await client.latestCheckpoint();
    expect({ trusted: (await trustStore.load())?.split("\n")[1], forkAccepted: forked.ok }).toEqual({
      trusted: "20",
      forkAccepted: false,
    });
  });
});

describe("saving to a memory trust store only over what was loaded", () => {
  it("refuses a save over a checkpoint other than the one it replaces", async () => {
    const store = createMemoryCheckpointStore("first");
    expect(await store.save("second", "other")).toBe(false);
    expect(await store.load()).toBe("first");
    expect(await store.save("second", "first")).toBe(true);
    expect(await store.load()).toBe("second");
  });
});

describe("a monitor whose trust store changes during a poll", () => {
  it("reports it rather than saving over the newer checkpoint", async () => {
    const c10 = await signed(honest, 10);
    const fetcher: LogFetcher = {
      readCheckpoint: async () => c10,
      readTile: async ({ level, width }: TileAddress) => (level === 0 ? concatBytes(...honest.slice(0, width)) : undefined),
      readEntryBundle: async () => undefined,
    };
    const inner = createMemoryCheckpointStore(new TextDecoder().decode(c10));
    const changing: CheckpointStore = {
      load: inner.load,
      save: async (checkpoint, replaces) => {
        await inner.save("changed by someone else\n", replaces);
        return inner.save(checkpoint, replaces);
      },
    };
    const monitor = createMonitor({ client: createLogClient({ fetcher, logVerifier: logVerifier() }), trustStore: changing, onEntry: async () => undefined });
    expect(await monitor.poll()).toEqual({ ok: false, error: "the trusted checkpoint changed while polling: is another monitor using the same trust store?" });
  });
});

describe("a trust store that never accepts a save", () => {
  it("gives up after a few attempts rather than trusting a checkpoint it couldn't save", async () => {
    const c10 = await signed(honest, 10);
    const fetcher: LogFetcher = {
      readCheckpoint: async () => c10,
      readTile: async ({ level, width }: TileAddress) => (level === 0 ? concatBytes(...honest.slice(0, width)) : undefined),
      readEntryBundle: async () => undefined,
    };
    const refusing: CheckpointStore = { load: async () => undefined, save: async () => false };
    const latest = await createLogClient({ fetcher, logVerifier: logVerifier(), trustStore: refusing }).latestCheckpoint();
    expect(latest).toEqual({ ok: false, error: "the trusted checkpoint kept changing while it was being checked" });
  });
});
