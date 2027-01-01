import type { Coordinator, ObjectStore } from "@tessellog/appender/internal";
import { rootHash } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { bytes, using } from "./harness.js";
import { indexedEntries, indexedFrom } from "./sequenced.js";

export type Harness<T> = { readonly subject: T; readonly cleanup: () => Promise<void> };

export type Setup<T> = () => Promise<Harness<T>>;

export const describeObjectStore = (name: string, setup: Setup<ObjectStore>): void => {
  describe(`${name} conforms to the ObjectStore contract`, () => {
    it("reports a missing object as undefined", () =>
      using(setup, async ({ subject: store }) => {
        expect(await store.get("tile/0/000")).toBeUndefined();
      }));

    it("returns what was put", () =>
      using(setup, async ({ subject: store }) => {
        await store.put("tile/0/000.p/1", bytes("hashes"));
        expect(await store.get("tile/0/000.p/1")).toEqual(bytes("hashes"));
      }));

    it("replaces an object put twice", () =>
      using(setup, async ({ subject: store }) => {
        await store.put("checkpoint", bytes("first"));
        await store.put("checkpoint", bytes("second"));
        expect(await store.get("checkpoint")).toEqual(bytes("second"));
      }));

    it("deletes objects, including ones that do not exist", () =>
      using(setup, async ({ subject: store }) => {
        await store.put("tile/entries/000.p/1", bytes("bundle"));
        await store.delete("tile/entries/000.p/1");
        await store.delete("tile/entries/000.p/2");
        expect(await store.get("tile/entries/000.p/1")).toBeUndefined();
      }));
    it("deletes many objects at once, including ones that do not exist", () =>
      using(setup, async ({ subject: store }) => {
        await store.put("tile/0/000.p/1", bytes("a"));
        await store.put("tile/0/000.p/2", bytes("b"));
        await store.put("tile/0/000", bytes("c"));
        await store.deleteMany(["tile/0/000.p/1", "tile/0/000.p/2", "tile/0/000.p/3"]);
        expect(await store.get("tile/0/000.p/1")).toBeUndefined();
        expect(await store.get("tile/0/000.p/2")).toBeUndefined();
        expect(await store.get("tile/0/000")).toEqual(bytes("c"));
      }));

    it("creates an object only if nothing is stored under its key", () =>
      using(setup, async ({ subject: store }) => {
        expect(await store.create("tile/0/000.p/1", bytes("first"))).toBe(true);
        expect(await store.create("tile/0/000.p/1", bytes("second"))).toBe(false);
        expect(await store.create("tile/0/000.p/1", bytes("first"))).toBe(false);
        expect(await store.get("tile/0/000.p/1")).toEqual(bytes("first"));
      }));

    it("creates an object only when it is expected to be absent", () =>
      using(setup, async ({ subject: store }) => {
        expect(await store.replace("checkpoint", bytes("first"), undefined)).toBe(true);
        expect(await store.replace("checkpoint", bytes("second"), undefined)).toBe(false);
        expect(await store.get("checkpoint")).toEqual(bytes("first"));
      }));

    it("replaces an object only when it holds the expected content", () =>
      using(setup, async ({ subject: store }) => {
        await store.put("checkpoint", bytes("first"));
        expect(await store.replace("checkpoint", bytes("second"), bytes("other"))).toBe(false);
        expect(await store.get("checkpoint")).toEqual(bytes("first"));
        expect(await store.replace("checkpoint", bytes("second"), bytes("first"))).toBe(true);
        expect(await store.get("checkpoint")).toEqual(bytes("second"));
      }));

    it("doesn't create an object that was expected to exist", () =>
      using(setup, async ({ subject: store }) => {
        expect(await store.replace("checkpoint", bytes("second"), bytes("first"))).toBe(false);
        expect(await store.get("checkpoint")).toBeUndefined();
      }));

    it("deletes nothing when given an empty list", () =>
      using(setup, async ({ subject: store }) => {
        await store.put("checkpoint", bytes("kept"));
        await store.deleteMany([]);
        expect(await store.get("checkpoint")).toEqual(bytes("kept"));
      }));

    it("lists every key under a prefix, in order, and none outside it", () =>
      using(setup, async ({ subject: store }) => {
        await Promise.all(["evidence/s-1/b", "evidence/s-1/a", "evidence/s-10/a", "evidence/s-", "other"].map((key) => store.put(key, bytes(key))));
        expect(await store.list("evidence/s-1/")).toEqual(["evidence/s-1/a", "evidence/s-1/b"]);
        expect(await store.list("missing/")).toEqual([]);
      }));

    it("lists keys beyond the first page of a listing", () =>
      using(setup, async ({ subject: store }) => {
        const keys = Array.from({ length: 1001 }, (_, i) => `many/${String(i).padStart(4, "0")}`);
        await Array.from({ length: Math.ceil(keys.length / 100) }, (_, round) => keys.slice(round * 100, (round + 1) * 100)).reduce<Promise<void>>(
          async (previous, round) => {
            await previous;
            await Promise.all(round.map((key) => store.put(key, bytes(key))));
          },
          Promise.resolve(),
        );
        expect(await store.list("many/")).toEqual(keys);
      }), 60_000);
  });
};

export const describeCoordinator = (name: string, setup: Setup<Coordinator>): void => {
  describe(`${name} conforms to the Coordinator contract`, () => {
    it("assigns contiguous indices across batches", () =>
      using(setup, async ({ subject: coordinator }) => {
        expect(await coordinator.sequence([bytes("a"), bytes("b")])).toBe(0n);
        expect(await coordinator.sequence([bytes("c")])).toBe(2n);
      }));

    it("gives concurrent batches distinct contiguous ranges", () =>
      using(setup, async ({ subject: coordinator }) => {
        const firsts = await Promise.all(
          Array.from({ length: 10 }, (_, i) => coordinator.sequence([bytes(`a${i}`), bytes(`b${i}`)])),
        );
        expect([...firsts].sort((a, b) => Number(a - b))).toEqual(
          Array.from({ length: 10 }, (_, i) => BigInt(i * 2)),
        );
      }));

    it("reserves no indices for an empty batch", () =>
      using(setup, async ({ subject: coordinator }) => {
        expect(await coordinator.sequence([])).toBe(0n);
        expect(await coordinator.sequence([bytes("a")])).toBe(0n);
        expect(await coordinator.sequence([])).toBe(1n);
        expect(await coordinator.sequence([bytes("b")])).toBe(1n);
        expect(indexedFrom(await coordinator.readSequenced(0n), 0n)).toEqual(indexedEntries(0n, [bytes("a"), bytes("b")]));
      }));

    it("reads back sequenced entries from an index in order", () =>
      using(setup, async ({ subject: coordinator }) => {
        await coordinator.sequence([bytes("a"), bytes("b")]);
        await coordinator.sequence([bytes("c")]);
        expect(indexedFrom(await coordinator.readSequenced(1n), 1n)).toEqual(indexedEntries(1n, [bytes("b"), bytes("c")]));
      }));

    it("starts with an empty tree", () =>
      using(setup, async ({ subject: coordinator }) => {
        expect(await coordinator.readTreeState()).toEqual({ size: 0n, rootHash: rootHash([]) });
      }));

    it("advances the tree state from the expected size", () =>
      using(setup, async ({ subject: coordinator }) => {
        const next = { size: 2n, rootHash: new Uint8Array(32).fill(1) };
        expect(await coordinator.advanceTreeState(0n, next)).toBe(true);
        expect(await coordinator.readTreeState()).toEqual(next);
      }));

    it("refuses to advance from a size it is not at", () =>
      using(setup, async ({ subject: coordinator }) => {
        expect(
          await coordinator.advanceTreeState(5n, { size: 7n, rootHash: new Uint8Array(32) }),
        ).toBe(false);
        expect((await coordinator.readTreeState()).size).toBe(0n);
      }));

    it("advances only from the size it is at, not from earlier sizes", () =>
      using(setup, async ({ subject: coordinator }) => {
        const two = { size: 2n, rootHash: new Uint8Array(32).fill(2) };
        const five = { size: 5n, rootHash: new Uint8Array(32).fill(5) };
        expect(await coordinator.advanceTreeState(0n, two)).toBe(true);
        expect(await coordinator.advanceTreeState(0n, five)).toBe(false);
        expect(await coordinator.readTreeState()).toEqual(two);
        expect(await coordinator.advanceTreeState(2n, five)).toBe(true);
        expect(await coordinator.readTreeState()).toEqual(five);
      }));

    it("lets exactly one of several concurrent advances from the same size win", () =>
      using(setup, async ({ subject: coordinator }) => {
        const candidates = Array.from({ length: 5 }, (_, i) => ({ size: BigInt(i + 1), rootHash: new Uint8Array(32).fill(i) }));
        const won = await Promise.all(candidates.map((next) => coordinator.advanceTreeState(0n, next)));
        expect(won.filter(Boolean)).toHaveLength(1);
        expect(await coordinator.readTreeState()).toEqual(candidates[won.indexOf(true)]);
      }));

    it("continues indices after forgetting every sequenced entry", () =>
      using(setup, async ({ subject: coordinator }) => {
        await coordinator.sequence([bytes("a"), bytes("b")]);
        await coordinator.forgetSequencedBefore(2n);
        expect(await coordinator.sequence([bytes("c")])).toBe(2n);
      }));

    it("forgets batches entirely below a size, keeping later entries readable", () =>
      using(setup, async ({ subject: coordinator }) => {
        await coordinator.sequence([bytes("a"), bytes("b")]);
        await coordinator.sequence([bytes("c"), bytes("d")]);
        await coordinator.forgetSequencedBefore(3n);
        expect(indexedFrom(await coordinator.readSequenced(3n), 3n)).toEqual(indexedEntries(3n, [bytes("d")]));
        expect(await coordinator.sequence([bytes("e")])).toBe(4n);
      }));

    it("forgets nothing more when asked to forget before a smaller size", () =>
      using(setup, async ({ subject: coordinator }) => {
        await coordinator.sequence([bytes("a"), bytes("b"), bytes("c")]);
        await coordinator.sequence([bytes("d")]);
        await coordinator.forgetSequencedBefore(3n);
        await coordinator.forgetSequencedBefore(1n);
        expect(indexedFrom(await coordinator.readSequenced(3n), 3n)).toEqual(indexedEntries(3n, [bytes("d")]));
        expect(await coordinator.sequence([bytes("e")])).toBe(4n);
      }));

    it("keeps later entries across repeated forgetting", () =>
      using(setup, async ({ subject: coordinator }) => {
        await coordinator.sequence([bytes("a")]);
        await coordinator.sequence([bytes("b")]);
        await coordinator.sequence([bytes("c"), bytes("d")]);
        await coordinator.forgetSequencedBefore(1n);
        await coordinator.forgetSequencedBefore(2n);
        expect(indexedFrom(await coordinator.readSequenced(2n), 2n)).toEqual(indexedEntries(2n, [bytes("c"), bytes("d")]));
      }));
  });
};
