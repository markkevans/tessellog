import { getEventListeners } from "node:events";
import { openCheckpoint, type Checkpoint } from "@tessellog/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppender, createMemoryDriver, type Appender, type AppenderOptions } from "../src/index.js";
import { LOG_KEY_NAME, logSigner, logVerifier } from "./fixtures/keys.js";

const CHECKPOINT_INTERVAL_MS = 10_000;

const entry = (text: string): Uint8Array => new TextEncoder().encode(text);

const appenderWith = (overrides?: Partial<AppenderOptions>): Appender =>
  createAppender({
    driver: createMemoryDriver(),
    signer: logSigner(),
    batching: { maxSize: 1 },
    ...overrides,
  });

const checkpointIn = async (message: Uint8Array): Promise<Checkpoint> => {
  const opened = await openCheckpoint({ message, origin: LOG_KEY_NAME, logVerifier: logVerifier() });
  if (!opened.ok) {
    throw new Error(opened.error);
  }
  return opened.value.checkpoint;
};

const tracked = <T>(promise: Promise<T>) => {
  let settled = false;
  const outcome = promise.then(
    (value) => {
      settled = true;
      return value;
    },
    (error: unknown) => {
      settled = true;
      throw error;
    },
  );
  return { outcome, settled: () => settled };
};

afterEach(() => {
  vi.useRealTimers();
});

describe("awaiting publication of an entry", () => {
  it("waits until a published checkpoint covers the entry", async () => {
    vi.useFakeTimers();
    const appender = appenderWith();
    const { index } = await appender.add(entry("a"));
    const awaited = tracked(appender.awaitPublication(index));
    await vi.advanceTimersByTimeAsync(CHECKPOINT_INTERVAL_MS - 1);
    expect(awaited.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await checkpointIn(await awaited.outcome)).size).toBe(1n);
  });

  it("resolves with the published checkpoint bytes", async () => {
    vi.useFakeTimers();
    const appender = appenderWith();
    const { index } = await appender.add(entry("a"));
    const awaited = appender.awaitPublication(index);
    await vi.advanceTimersByTimeAsync(CHECKPOINT_INTERVAL_MS);
    expect(await awaited).toEqual(await appender.reader.readCheckpoint());
  });

  it("resolves at once for an entry that is already published", async () => {
    vi.useFakeTimers();
    const appender = appenderWith();
    const { index } = await appender.add(entry("a"));
    await vi.advanceTimersByTimeAsync(CHECKPOINT_INTERVAL_MS);
    const awaited = tracked(appender.awaitPublication(index));
    await vi.advanceTimersByTimeAsync(0);
    expect(awaited.settled()).toBe(true);
  });

  it("waits for a later checkpoint when the entry arrived after the last one", async () => {
    vi.useFakeTimers();
    const appender = appenderWith();
    await appender.add(entry("a"));
    await vi.advanceTimersByTimeAsync(CHECKPOINT_INTERVAL_MS);
    const { index } = await appender.add(entry("b"));
    const awaited = tracked(appender.awaitPublication(index));
    await vi.advanceTimersByTimeAsync(CHECKPOINT_INTERVAL_MS - 1);
    expect(awaited.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await checkpointIn(await awaited.outcome)).size).toBe(2n);
  });

  it("resolves through the final checkpoint published at shutdown", async () => {
    const appender = appenderWith();
    const { index } = await appender.add(entry("a"));
    const awaited = appender.awaitPublication(index);
    await appender.shutdown();
    expect((await checkpointIn(await awaited)).size).toBe(1n);
  });

  it("rejects when the appender shuts down before the index is published", async () => {
    const appender = appenderWith();
    const awaited = appender.awaitPublication(5n);
    await appender.shutdown();
    await expect(awaited).rejects.toEqual(new Error("appender shut down before index 5 was published"));
  });

  it("rejects an index that a shut-down appender never published", async () => {
    const appender = appenderWith();
    await appender.shutdown();
    await expect(appender.awaitPublication(0n)).rejects.toEqual(new Error("appender shut down before index 0 was published"));
  });

  it("stops waiting when its signal aborts, with the signal's reason", async () => {
    vi.useFakeTimers();
    const appender = appenderWith();
    const { index } = await appender.add(entry("a"));
    const controller = new AbortController();
    const awaited = tracked(appender.awaitPublication(index, { signal: controller.signal }));
    controller.abort(new Error("gave up waiting"));
    await expect(awaited.outcome).rejects.toThrow("gave up waiting");
    await vi.advanceTimersByTimeAsync(CHECKPOINT_INTERVAL_MS);
    expect(await appender.awaitPublication(index)).toEqual(await appender.reader.readCheckpoint());
  });

  it("stops at once for a signal that has already aborted", async () => {
    const appender = appenderWith();
    await expect(appender.awaitPublication(0n, { signal: AbortSignal.abort(new Error("too late")) })).rejects.toThrow(
      "too late",
    );
    await appender.shutdown();
  });

  it("forgets an abandoned wait, so shutdown does not reject it again", async () => {
    const appender = appenderWith();
    const controller = new AbortController();
    const awaited = appender.awaitPublication(5n, { signal: controller.signal });
    controller.abort(new Error("abandoned"));
    await expect(awaited).rejects.toThrow("abandoned");
    await appender.shutdown();
  });

  it("still resolves a wait whose signal never aborts", async () => {
    const appender = appenderWith();
    const { index } = await appender.add(entry("a"));
    const awaited = appender.awaitPublication(index, { signal: new AbortController().signal });
    await appender.shutdown();
    expect((await checkpointIn(await awaited)).size).toBe(1n);
  });

  it("lets go of its signal once a wait is over, whether it was published or shut down", async () => {
    const appender = appenderWith();
    const { signal } = new AbortController();
    const { index } = await appender.add(entry("a"));
    const published = appender.awaitPublication(index, { signal });
    const neverPublished = appender.awaitPublication(9n, { signal }).catch(() => undefined);
    await appender.shutdown();
    await Promise.all([published, neverPublished]);
    expect(getEventListeners(signal, "abort")).toEqual([]);
  });

  it("rejects a negative index", async () => {
    const appender = appenderWith();
    await expect(appender.awaitPublication(-1n)).rejects.toThrow(new RangeError("index must not be negative, got -1"));
    await appender.shutdown();
  });
});
