import { createAppender, createMemoryDriver, type Appender } from "@tessellog/appender";
import {
  formatCheckpoint,
  generateNoteKey,
  noteText,
  parseCheckpoint,
  parseSignerKey,
  parseVerifierKey,
  type Checkpoint,
  type NoteKeyPair,
  type Result,
} from "@tessellog/core";
import { describe, expect, it } from "vitest";
import {
  createLogClient,
  createMemoryCheckpointStore,
  createMonitor,
  type CheckpointStore,
  type LogFetcher,
  type StreamedEntry,
} from "../src/index.js";

const ORIGIN = "example.com/monitored";


const unwrap = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const logWith = async (keys: NoteKeyPair, texts: readonly string[]): Promise<Appender> => {
  const appender = createAppender({
    driver: createMemoryDriver(),
    signer: unwrap(parseSignerKey(keys.signerKey)),
    batching: { writeAtSize: 1 },
    checkpointInterval: 10,
  });
  await appendTo(appender, texts);
  return appender;
};

const appendTo = async (appender: Appender, texts: readonly string[]): Promise<void> => {
  const added = await Promise.all(texts.map((text) => appender.add(bytes(text))));
  const last = added.at(-1);
  await (last === undefined ? Promise.resolve() : appender.awaitPublication(last.index));
};

const withLogs = async (
  keys: NoteKeyPair,
  contents: readonly (readonly string[])[],
  test: (logs: readonly Appender[]) => Promise<void>,
): Promise<void> => {
  const logs = await Promise.all(contents.map((texts) => logWith(keys, texts)));
  try {
    await test(logs);
  } finally {
    await Promise.all(logs.map((log) => log.shutdown()));
  }
};

const required = <T>(value: T | undefined): T => {
  if (value === undefined) {
    throw new Error("missing fixture log");
  }
  return value;
};

const errorOf = <T>(result: Result<T>): string => (result.ok ? "unexpectedly succeeded" : result.error);

const switchableFetcher = (initial: LogFetcher) => {
  let current = initial;
  const fetcher: LogFetcher = {
    readCheckpoint: () => current.readCheckpoint(),
    readTile: (address) => current.readTile(address),
    readEntryBundle: (address) => current.readEntryBundle(address),
  };
  return { fetcher, switchTo: (next: LogFetcher) => (current = next) };
};

const monitorOf = (fetcher: LogFetcher, keys: NoteKeyPair, trusted?: Checkpoint) => {
  const seen: StreamedEntry[] = [];
  const trustStore: CheckpointStore = createMemoryCheckpointStore(trusted === undefined ? undefined : formatCheckpoint(trusted));
  const monitor = createMonitor({
    client: createLogClient({ fetcher, logVerifier: unwrap(parseVerifierKey(keys.verifierKey)) }),
    trustStore,
    onEntry: async (entry) => {
      seen.push(entry);
    },
  });
  const trustedNow = async (): Promise<Checkpoint | undefined> => {
    const text = await trustStore.load();
    if (text === undefined) return undefined;
    const parsed = parseCheckpoint(noteText(text));
    if (!parsed.ok) throw new Error(parsed.error);
    return parsed.value;
  };
  return { monitor, seen, trusted: trustedNow };
};

const texts = (seen: readonly StreamedEntry[]) => seen.map(({ index, entry }) => [index, new TextDecoder().decode(entry)]);

const keysFor = () => unwrap(generateNoteKey({ name: ORIGIN }));

describe("monitoring a log", () => {
  it("reports every entry of a log it has never seen, in order", () => {
    const keys = keysFor();
    return withLogs(keys, [["a", "b", "c"]], async ([log]) => {
      const { monitor, seen, trusted } = monitorOf(required(log).reader, keys);
      const polled = unwrap(await monitor.poll());
      expect(polled.checkpoint.size).toBe(3n);
      expect(polled.newEntries).toBe(3n);
      expect(polled.stale).toBe(false);
      expect(texts(seen)).toEqual([
        [0n, "a"],
        [1n, "b"],
        [2n, "c"],
      ]);
      expect(await trusted()).toEqual(polled.checkpoint);
    });
  });

  it("reports only entries added since the last poll", () => {
    const keys = keysFor();
    return withLogs(keys, [["a", "b"]], async ([log]) => {
      const { monitor, seen } = monitorOf(required(log).reader, keys);
      await monitor.poll();
      await appendTo(required(log), ["c", "d"]);
      expect(unwrap(await monitor.poll()).newEntries).toBe(2n);
      expect(texts(seen).slice(2)).toEqual([
        [2n, "c"],
        [3n, "d"],
      ]);
    });
  });

  it("reports nothing when the log has not grown", () => {
    const keys = keysFor();
    return withLogs(keys, [["a"]], async ([log]) => {
      const { monitor } = monitorOf(required(log).reader, keys);
      await monitor.poll();
      expect(unwrap(await monitor.poll()).newEntries).toBe(0n);
    });
  });

  it("resumes from a checkpoint it trusted before", () => {
    const keys = keysFor();
    return withLogs(keys, [["a", "b"]], async ([log]) => {
      const first = monitorOf(required(log).reader, keys);
      const trusted = unwrap(await first.monitor.poll()).checkpoint;
      await appendTo(required(log), ["c"]);
      const resumed = monitorOf(required(log).reader, keys, trusted);
      await resumed.monitor.poll();
      expect(texts(resumed.seen)).toEqual([[2n, "c"]]);
    });
  });

  it("raises the alarm when the log forks, and keeps trusting the last good checkpoint", () => {
    const keys = keysFor();
    return withLogs(keys, [["a", "b"], ["a", "x", "y"]], async ([honest, forked]) => {
      const { fetcher, switchTo } = switchableFetcher(required(honest).reader);
      const { monitor, seen, trusted } = monitorOf(fetcher, keys);
      const good = unwrap(await monitor.poll()).checkpoint;
      switchTo(required(forked).reader);
      expect(errorOf(await monitor.poll())).toMatch(/^log is inconsistent with the trusted checkpoint of size 2: /);
      expect(await trusted()).toEqual(good);
      expect(seen).toHaveLength(2);
    });
  });

  it("treats an older checkpoint with the same history as out of date, reporting nothing and keeping its trust", () => {
    const keys = keysFor();
    return withLogs(keys, [["a", "b", "c"]], async ([log]) => {
      const reader = required(log).reader;
      const { monitor, trusted } = monitorOf(reader, keys);
      const good = unwrap(await monitor.poll()).checkpoint;
      await withLogs(keys, [["a"]], async ([older]) => {
        const { fetcher } = switchableFetcher({ ...reader, readCheckpoint: () => required(older).reader.readCheckpoint() });
        const stale = monitorOf(fetcher, keys, good);
        expect(unwrap(await stale.monitor.poll())).toEqual({ checkpoint: good, newEntries: 0n, stale: true, served: expect.objectContaining({ size: 1n }) });
        expect(await stale.trusted()).toEqual(good);
      });
      expect(await trusted()).toEqual(good);
    });
  });

  it("raises the alarm when the log shrinks to a different history", () => {
    const keys = keysFor();
    return withLogs(keys, [["a", "b", "c"], ["x"]], async ([longer, shorter]) => {
      const { fetcher, switchTo } = switchableFetcher(required(longer).reader);
      const { monitor, trusted } = monitorOf(fetcher, keys);
      const good = unwrap(await monitor.poll()).checkpoint;
      switchTo(required(shorter).reader);
      expect(errorOf(await monitor.poll())).toMatch(/^log is inconsistent with the trusted checkpoint of size 3: /);
      expect(await trusted()).toEqual(good);
    });
  });

  it("reports a trusted checkpoint it cannot read", () => {
    const keys = keysFor();
    return withLogs(keys, [["a"]], async ([log]) => {
      const monitor = createMonitor({
        client: createLogClient({ fetcher: required(log).reader, logVerifier: unwrap(parseVerifierKey(keys.verifierKey)) }),
        trustStore: { load: () => Promise.reject(new Error("disk unplugged")), save: () => Promise.resolve(true) },
        onEntry: () => Promise.resolve(),
      });
      expect(errorOf(await monitor.poll())).toBe("cannot read the trusted checkpoint: disk unplugged");
    });
  });

  it("reports a trusted checkpoint it cannot save", () => {
    const keys = keysFor();
    return withLogs(keys, [["a"]], async ([log]) => {
      const monitor = createMonitor({
        client: createLogClient({ fetcher: required(log).reader, logVerifier: unwrap(parseVerifierKey(keys.verifierKey)) }),
        trustStore: { load: () => Promise.resolve(undefined), save: () => Promise.reject(new Error("disk full")) },
        onEntry: () => Promise.resolve(),
      });
      expect(errorOf(await monitor.poll())).toBe("cannot save the trusted checkpoint: disk full");
    });
  });

  it("remembers what it trusted in memory when given no store", () => {
    const keys = keysFor();
    return withLogs(keys, [["a", "b"]], async ([log]) => {
      const seen: StreamedEntry[] = [];
      const monitor = createMonitor({
        client: createLogClient({ fetcher: required(log).reader, logVerifier: unwrap(parseVerifierKey(keys.verifierKey)) }),
        onEntry: async (entry) => {
          seen.push(entry);
        },
      });
      await monitor.poll();
      expect(unwrap(await monitor.poll()).newEntries).toBe(0n);
      expect(seen).toHaveLength(2);
    });
  });

  it("refuses a checkpoint it cannot verify", () => {
    const keys = keysFor();
    return withLogs(keys, [["a"]], async ([log]) => {
      const { monitor, seen, trusted } = monitorOf(required(log).reader, keysFor());
      expect(errorOf(await monitor.poll())).toBe("note has no verifiable signatures");
      expect(await trusted()).toBeUndefined();
      expect(seen).toEqual([]);
    });
  });

  it("refuses entries that do not match the checkpoint, and does not advance", () => {
    const keys = keysFor();
    return withLogs(keys, [["a", "b"]], async ([log]) => {
      const reader = required(log).reader;
      const tampered: LogFetcher = {
        ...reader,
        readEntryBundle: async (address) => {
          const bundle = await reader.readEntryBundle(address);
          return bundle?.map((byte) => (byte === "b".charCodeAt(0) ? "z".charCodeAt(0) : byte));
        },
      };
      const { monitor, trusted } = monitorOf(tampered, keys);
      expect(errorOf(await monitor.poll())).toBe("entry 1: calculated root does not match expected root");
      expect(await trusted()).toBeUndefined();
    });
  });
});
