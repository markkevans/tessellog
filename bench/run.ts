import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { cpus, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { createAppender, createMemoryDriver, type Appender } from "@tessellog/appender";
import type { LogDriver } from "@tessellog/appender/driver";
import { createLogClient, type LogClient } from "@tessellog/client";
import { createTlogProofMaker, type TlogProofMaker } from "@tessellog/client/experimental";
import {
  generateNoteKey,
  leafHash,
  signerFromKey,
  verifierFromKey,
  type Checkpoint,
  type NoteSigner,
  type NoteVerifier,
} from "@tessellog/core";
import { parseTlogProof, verifyTlogProof } from "@tessellog/core/experimental";
import { openPosixDriver } from "@tessellog/driver-posix";
import { createLogHandler } from "@tessellog/http";
import { serveNode } from "@tessellog/http/node";

const ROUND = 4096;
const ENTRY_BYTES = 100;

const keys = (() => {
  const made = generateNoteKey({ name: "bench.example/log" });
  if (!made.ok) throw new Error(made.error);
  return { signer: signerFromKey(made.value.signerKey), verifier: verifierFromKey(made.value.verifierKey) };
})();

const entryAt = (index: number): Uint8Array => {
  const label = new TextEncoder().encode(`entry ${index} `);
  return Uint8Array.from({ length: ENTRY_BYTES }, (_, i) => label[i % label.length] ?? 0);
};

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
};

const percentile = (values: readonly number[], p: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? Number.NaN;
};

const repeat = async (times: number, run: () => Promise<number>): Promise<readonly number[]> => {
  const results: number[] = [];
  for (const _ of Array.from({ length: times })) {
    results.push(await run());
  }
  return results;
};

const fmt = (n: number, digits = 0): string => n.toLocaleString("en-GB", { maximumFractionDigits: digits, minimumFractionDigits: digits });

const line = (label: string, value: string): void => console.log(`  ${label.padEnd(50)} ${value}`);

const appenderFor = (driver: LogDriver, signer: NoteSigner, options: { readonly antispam?: boolean } = {}): Appender =>
  createAppender({
    driver,
    signer,
    batching: { writeAtSize: 256, writeAtAge: 0 },
    checkpointInterval: 100,
    pushback: { maxOutstanding: ROUND * 2 },
    garbageCollection: { interval: 0 },
    ...(options.antispam === true ? { antispam: {} } : {}),
  });

const addAll = async (appender: Appender, count: number, from = 0): Promise<void> => {
  if (from >= count) return;
  const size = Math.min(ROUND, count - from);
  const added = await Promise.all(Array.from({ length: size }, (_, i) => appender.add(entryAt(from + i))));
  await appender.awaitPublication(added.at(-1)?.index ?? 0n);
  return addAll(appender, count, from + size);
};

const timeAppend = async (open: () => Promise<{ readonly driver: LogDriver; readonly done: () => Promise<void> }>, count: number, antispam = false): Promise<number> => {
  const { driver, done } = await open();
  const appender = appenderFor(driver, keys.signer, { antispam });
  const started = performance.now();
  await addAll(appender, count);
  const elapsed = performance.now() - started;
  await appender.shutdown();
  await done();
  return (count / elapsed) * 1000;
};

const withFolder = async <T>(use: (folder: string) => Promise<T>): Promise<T> => {
  const folder = await mkdtemp(join(tmpdir(), "tessellog-bench-"));
  try {
    return await use(folder);
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  }
};

const posixOpener = (folder: string) => async () => {
  const root = await mkdtemp(join(folder, "log-"));
  const driver = await openPosixDriver({ root });
  return { driver, done: () => driver.close() };
};

const memoryOpener = async () => ({ driver: createMemoryDriver(), done: async () => undefined });

const appending = async (): Promise<void> => {
  console.log(`\nAppending (${ENTRY_BYTES}-byte entries, added ${fmt(ROUND)} at a time; median of 3 runs)`);
  line("memory driver, 100,000 entries", `${fmt(median(await repeat(3, () => timeAppend(memoryOpener, 100_000))))} entries/s`);
  await withFolder(async (folder) => {
    line("POSIX driver, 100,000 entries", `${fmt(median(await repeat(3, () => timeAppend(posixOpener(folder), 100_000))))} entries/s`);
    line("POSIX driver with antispam, 100,000 entries", `${fmt(median(await repeat(3, () => timeAppend(posixOpener(folder), 100_000, true))))} entries/s`);
  });
};

const latency = async (): Promise<void> => {
  console.log("\nLatency on a quiet log (POSIX driver, one entry at a time; 200 entries)");
  await withFolder(async (folder) => {
    const driver = await openPosixDriver({ root: folder });
    const appender = createAppender({ driver, signer: keys.signer, batching: { writeAtSize: 256, writeAtAge: 0 }, checkpointInterval: 100 });
    const addTimes: number[] = [];
    const publishTimes: number[] = [];
    for (const i of Array.from({ length: 200 }, (_, k) => k)) {
      const started = performance.now();
      const { index } = await appender.add(entryAt(i));
      addTimes.push(performance.now() - started);
      await appender.awaitPublication(index);
      publishTimes.push(performance.now() - started);
    }
    await appender.shutdown();
    await driver.close();
    line("add resolves (position stored on disk)", `median ${fmt(median(addTimes), 1)} ms, 99th percentile ${fmt(percentile(addTimes, 0.99), 1)} ms`);
    line("provable (checkpointInterval 100 ms)", `median ${fmt(median(publishTimes), 1)} ms, 99th percentile ${fmt(percentile(publishTimes, 0.99), 1)} ms`);
  });
};

type BuiltLog = { readonly client: LogClient; readonly proofs: TlogProofMaker; readonly half: Checkpoint; readonly full: Checkpoint; readonly seconds: number };

const latest = async (client: LogClient): Promise<Checkpoint> => {
  const opened = await client.latestCheckpoint();
  if (!opened.ok) throw new Error(opened.error);
  return opened.value.checkpoint;
};

const buildLog = async (size: number, verifier: NoteVerifier): Promise<BuiltLog> => {
  const appender = appenderFor(createMemoryDriver(), keys.signer);
  const client = createLogClient({ fetcher: appender.reader, logVerifier: verifier });
  const proofs = createTlogProofMaker({ fetcher: appender.reader, logVerifier: verifier });
  const started = performance.now();
  await addAll(appender, size / 2);
  const half = await latest(client);
  await addAll(appender, size, size / 2);
  const full = await latest(client);
  const seconds = (performance.now() - started) / 1000;
  await appender.shutdown();
  return { client, proofs, half, full, seconds };
};

const SAMPLE = 200;

const sampleIndices = (size: number): readonly bigint[] =>
  Array.from({ length: SAMPLE }, (_, i) => BigInt(Math.floor(((i * 7919) % SAMPLE) * (size / SAMPLE))));

const proving = async (size: number): Promise<void> => {
  const log = await buildLog(size, keys.verifier);
  console.log(`\nProofs on a ${fmt(size)}-entry log (built in memory in ${fmt(log.seconds, 1)} s)`);
  const indices = sampleIndices(size);
  const proveTimes: number[] = [];
  for (const index of indices) {
    const started = performance.now();
    const proved = await log.client.proveInclusion({ entry: entryAt(Number(index)), index, checkpoint: log.full });
    if (!proved.ok) throw new Error(proved.error);
    proveTimes.push(performance.now() - started);
  }
  line("inclusion proof, fetched and checked by a client", `median ${fmt(median(proveTimes), 2)} ms (${SAMPLE} entries)`);
  const consistency = await repeat(20, async () => {
    const started = performance.now();
    const checked = await log.client.checkConsistency(log.half, log.full);
    if (!checked.ok) throw new Error(checked.error);
    return performance.now() - started;
  });
  line(`consistency proof, ${fmt(size / 2)} to ${fmt(size)}`, `median ${fmt(median(consistency), 2)} ms (20 runs)`);
  const made = await log.proofs.make({ index: indices[1] ?? 0n });
  if (!made.ok) throw new Error(made.error);
  const parsed = parseTlogProof(made.value);
  if (!parsed.ok) throw new Error(parsed.error);
  line("offline proof (tlog proof) size", `${fmt(made.value.length)} bytes, ${parsed.value.proof.length} hashes`);
  const leaf = leafHash(entryAt(Number(indices[1] ?? 0n)));
  const offline = await repeat(200, async () => {
    const started = performance.now();
    const verdict = await verifyTlogProof({ proof: made.value, leafHash: leaf, origin: keys.verifier.name, logVerifier: keys.verifier });
    if (verdict.kind !== "verified") throw new Error(verdict.error);
    return performance.now() - started;
  });
  line("offline proof, checked with no network", `median ${fmt(median(offline), 2)} ms (200 runs)`);
  const streamed = await repeat(3, async () => {
    const started = performance.now();
    for await (const entry of log.client.entries({ checkpoint: log.full })) {
      if (!entry.ok) throw new Error(entry.error);
    }
    return (size / (performance.now() - started)) * 1000;
  });
  line("streaming every entry, each one proven", `${fmt(median(streamed))} entries/s (median of 3)`);
};

const HTTP_SECONDS = 10;

const isConnectionReset = (error: unknown): boolean =>
  error instanceof TypeError && error.cause instanceof Error && "code" in error.cause && error.cause.code === "ECONNRESET";

const postEntry = async (url: string, body: Uint8Array, attempt = 0): Promise<Response> =>
  fetch(new URL("add", url), { method: "POST", body: Uint8Array.from(body) }).catch(async (error: unknown) => {
    if (!isConnectionReset(error) || attempt >= 5) throw error;
    await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
    return postEntry(url, body, attempt + 1);
  });

const httpClients = async (url: string, clients: number): Promise<{ readonly perSecond: number; readonly latencies: readonly number[] }> => {
  const latencies: number[] = [];
  const stopAt = performance.now() + HTTP_SECONDS * 1000;
  const client = async (id: number): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, id * 5));
    const send = async (n: number): Promise<void> => {
      if (performance.now() >= stopAt) return;
      const started = performance.now();
      const response = await postEntry(url, entryAt(id * 1_000_000 + n));
      await response.text();
      if (response.status !== 200) throw new Error(`POST /add answered ${response.status}`);
      latencies.push(performance.now() - started);
      return send(n + 1);
    };
    return send(0);
  };
  const started = performance.now();
  await Promise.all(Array.from({ length: clients }, (_, id) => client(id)));
  return { perSecond: (latencies.length / (performance.now() - started)) * 1000, latencies };
};

const overHttp = async (): Promise<void> => {
  console.log(`\nAdding over HTTP (POSIX driver, tessellog serve's defaults: checkpoint every 1 s; ${HTTP_SECONDS} s per run)`);
  for (const clients of [100, 400]) {
    await withFolder(async (folder) => {
      const driver = await openPosixDriver({ root: folder });
      const appender = createAppender({ driver, signer: keys.signer, checkpointInterval: 1000, pushback: { maxOutstanding: ROUND * 2 } });
      const server = await serveNode({ handler: createLogHandler({ appender }), port: 0, host: "127.0.0.1", onError: (error) => console.error(error) });
      try {
        const { perSecond, latencies } = await httpClients(server.url, clients);
        line(`${clients} clients, each waiting for its entry to publish`, `${fmt(perSecond)} entries/s, median ${fmt(median(latencies))} ms per add`);
      } finally {
        await server.close();
        await appender.shutdown();
        await driver.close();
      }
    });
  }
};

const sizeOf = async (path: string): Promise<{ readonly bytes: number; readonly files: number }> => {
  const entries = await readdir(path, { withFileTypes: true });
  const parts = await Promise.all(
    entries.map(async (entry) => {
      const child = join(path, entry.name);
      return entry.isDirectory() ? sizeOf(child) : { bytes: (await stat(child)).size, files: 1 };
    }),
  );
  return parts.reduce((total, part) => ({ bytes: total.bytes + part.bytes, files: total.files + part.files }), { bytes: 0, files: 0 });
};

const storage = async (count: number): Promise<void> => {
  console.log(`\nStorage for ${fmt(count)} ${ENTRY_BYTES}-byte entries (POSIX driver, after garbage collection)`);
  await withFolder(async (folder) => {
    const driver = await openPosixDriver({ root: folder });
    const appender = createAppender({
      driver,
      signer: keys.signer,
      batching: { writeAtSize: 256, writeAtAge: 0 },
      checkpointInterval: 100,
      pushback: { maxOutstanding: ROUND * 2 },
      garbageCollection: { interval: 50 },
    });
    await addAll(appender, count);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await appender.shutdown();
    await driver.close();
    const total = await sizeOf(folder);
    const tiles = await sizeOf(join(folder, "tile"));
    const state = await sizeOf(join(folder, ".state"));
    const bundles = await sizeOf(join(folder, "tile", "entries"));
    const hashes = { bytes: tiles.bytes - bundles.bytes, files: tiles.files - bundles.files };
    line("entry bundles", `${fmt(bundles.bytes / 1e6, 1)} MB in ${fmt(bundles.files)} files`);
    line("tiles of hashes", `${fmt(hashes.bytes / 1e6, 1)} MB in ${fmt(hashes.files)} files`);
    line("private state (.state)", `${fmt(state.bytes / 1e6, 2)} MB in ${fmt(state.files)} files`);
    line("total on disk (file contents)", `${fmt(total.bytes / 1e6, 1)} MB, ${fmt(total.bytes / count, 1)} bytes per entry`);
  });
};

console.log(`tessellog benchmark: Node ${process.version}, ${cpus()[0]?.model ?? "unknown CPU"}, ${cpus().length} cores, ${fmt(totalmem() / 2 ** 30)} GB`);
const only = process.argv[2];
const sections: Readonly<Record<string, () => Promise<void>>> = {
  append: appending,
  latency,
  http: overHttp,
  proofs: () => proving(1_000_000),
  storage: () => storage(100_000),
};
for (const [name, run] of Object.entries(sections)) {
  if (only === undefined || only === name) {
    await run();
  }
}
