import { createAppender, createMemoryDriver } from "@tessellog/appender";
import type { LogDriver } from "@tessellog/appender/driver";
import { signNote } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { checkLogInvariants, faultyDriver } from "../src/index.js";
import { TEST_ORIGIN, testSigner, testVerifier } from "../src/keys.js";

const entry = (text: string): Uint8Array => new TextEncoder().encode(text);

type Logged = {
  readonly driver: LogDriver;
  readonly acknowledged: readonly { readonly entry: Uint8Array; readonly index: bigint }[];
  readonly checkpoints: readonly Uint8Array[];
};

const logOf = async (texts: readonly string[], driver: LogDriver = createMemoryDriver()): Promise<Logged> => {
  const appender = createAppender({ driver, signer: testSigner(), batching: { writeAtSize: 1 }, checkpointInterval: 10 });
  const acknowledged = await Promise.all(texts.map(async (text) => ({ entry: entry(text), index: (await appender.add(entry(text))).index })));
  const last = acknowledged.at(-1);
  const checkpoint = last === undefined ? undefined : await appender.awaitPublication(last.index);
  await appender.shutdown();
  return { driver, acknowledged, checkpoints: checkpoint === undefined ? [] : [checkpoint] };
};

const violationsOf = (logged: Logged) =>
  checkLogInvariants({ origin: TEST_ORIGIN, logVerifier: testVerifier(), ...logged });

describe("a fault-injecting driver", () => {
  it("fails the chosen call of a method and passes everything else through", async () => {
    const driver = faultyDriver(createMemoryDriver(), [{ method: "sequence", call: 2, kind: "fail" }]);
    expect(await driver.sequence([entry("a")])).toBe(0n);
    await expect(driver.sequence([entry("b")])).rejects.toThrow("injected failure: sequence call 2");
    expect(await driver.sequence([entry("c")])).toBe(1n);
  });

  it("crashes at the chosen call, so that call and every later one fail", async () => {
    const inner = createMemoryDriver();
    const driver = faultyDriver(inner, [{ method: "sequence", call: 2, kind: "crash" }]);
    await driver.sequence([entry("a")]);
    await expect(driver.sequence([entry("b")])).rejects.toThrow("injected crash: sequence call 2");
    await expect(driver.readTreeState()).rejects.toThrow("driver crashed");
    expect(await inner.sequence([entry("c")])).toBe(1n);
  });

  it("lets the chosen call land and then reports it failed, as storage that times out after writing does", async () => {
    const inner = createMemoryDriver();
    const driver = faultyDriver(inner, [{ method: "sequence", call: 1, kind: "land-then-fail" }]);
    await expect(driver.sequence([entry("a")])).rejects.toThrow("injected failure after landing: sequence call 1");
    expect(await driver.sequence([entry("b")])).toBe(1n);
  });

  it("lets the chosen call land and then crashes", async () => {
    const inner = createMemoryDriver();
    const driver = faultyDriver(inner, [{ method: "sequence", call: 1, kind: "land-then-crash" }]);
    await expect(driver.sequence([entry("a")])).rejects.toThrow("injected crash after landing: sequence call 1");
    await expect(driver.readTreeState()).rejects.toThrow("driver crashed");
    expect(await inner.sequence([entry("b")])).toBe(1n);
  });
});

describe("checking a log's invariants", () => {
  it("finds nothing wrong with an honest log", async () => {
    expect(await violationsOf(await logOf(["a", "b", "c"]))).toEqual([]);
  });

  it("reports an acknowledged entry that doesn't verify at its index", async () => {
    const logged = await logOf(["a", "b", "c"]);
    const misplaced = { ...logged, acknowledged: [{ entry: entry("c"), index: 1n }] };
    expect(await violationsOf(misplaced)).toEqual([
      "entry acknowledged at index 1 does not verify in the latest checkpoint: calculated root does not match expected root",
    ]);
  });

  it("reports an acknowledged entry beyond the latest checkpoint", async () => {
    const logged = await logOf(["a"]);
    expect(await violationsOf({ ...logged, acknowledged: [{ entry: entry("z"), index: 5n }] })).toEqual([
      "entry acknowledged at index 5 is outside the latest checkpoint of size 1",
    ]);
  });

  it("reports a published size that went down", async () => {
    const small = await logOf(["a"]);
    const large = await logOf(["a", "b"]);
    expect(await violationsOf({ ...large, acknowledged: [], checkpoints: [...large.checkpoints, ...small.checkpoints] })).toEqual([
      "published size went down from 2 to 1",
    ]);
  });

  it("reports two published checkpoints that are not consistent", async () => {
    const forked = await logOf(["x", "y"]);
    const honest = await logOf(["a", "b", "c", "d"]);
    expect(await violationsOf({ ...honest, acknowledged: [], checkpoints: [...forked.checkpoints, ...honest.checkpoints] })).toEqual([
      "checkpoints at sizes 2 and 4 are not consistent: calculated root does not match expected root",
    ]);
  });

  it("treats an empty published checkpoint as consistent with whatever follows", async () => {
    const empty = createMemoryDriver();
    const appender = createAppender({ driver: empty, signer: testSigner(), checkpointInterval: 10 });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await appender.shutdown();
    const emptyCheckpoint = await empty.readCheckpoint();
    const logged = await logOf(["a", "b"]);
    expect(await violationsOf({ ...logged, checkpoints: [emptyCheckpoint ?? new Uint8Array(), ...logged.checkpoints] })).toEqual([]);
  });

  it("reports an empty published checkpoint whose root is not the empty tree's", async () => {
    const signed = await signNote({ text: `${TEST_ORIGIN}\n0\nAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=\n`, signers: [testSigner()] });
    const logged = await logOf(["a", "b"]);
    expect(await violationsOf({ ...logged, checkpoints: [entry(signed.ok ? signed.value : ""), ...logged.checkpoints] })).toEqual([
      "checkpoints at sizes 0 and 2 are not consistent: an empty checkpoint must have the empty root",
    ]);
  });

  it("reports a published checkpoint that doesn't open", async () => {
    const logged = await logOf(["a"]);
    expect(await violationsOf({ ...logged, checkpoints: [entry("not a checkpoint\n")] })).toEqual([
      "published checkpoint 0 does not open: malformed note",
    ]);
  });
});
