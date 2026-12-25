import { formatCheckpoint, rootHash, signNote } from "@tessellog/core";
import { describe, expect, it, vi } from "vitest";
import { createAppender, createMemoryDriver, type LogDriver } from "../src/index.js";
import { LOG_KEY_NAME, logSigner, logVerifier, SECOND_LOG_SKEY, SECOND_LOG_VKEY, signerFor, verifierFor } from "./fixtures/keys.js";

const entry = (text: string): Uint8Array => new TextEncoder().encode(text);

const withoutVerifier = () => {
  const signer = logSigner();
  return { name: signer.name, keyId: signer.keyId, sign: (message: Uint8Array) => signer.sign(message) };
};

const publishedLog = async (): Promise<LogDriver> => {
  const driver = createMemoryDriver();
  const appender = createAppender({ driver, signer: logSigner(), batching: { maxSize: 1 }, checkpointInterval: 10 });
  const added = await Promise.all(["a", "b", "c"].map((text) => appender.add(entry(text))));
  await appender.awaitPublication(added.at(-1)?.index ?? 0n);
  await appender.shutdown();
  return driver;
};

const errorsOnRestart = async (driver: LogDriver): Promise<readonly string[]> => {
  const errors: string[] = [];
  const appender = createAppender({
    driver,
    signer: logSigner(),
    batching: { maxSize: 1 },
    checkpointInterval: 10,
    onError: (error) => errors.push(error instanceof Error ? error.message : String(error)),
  });
  await appender.add(entry("d")).catch(() => undefined);
  await vi.waitFor(() => expect(errors.length).toBeGreaterThan(0));
  await appender.shutdown();
  return errors;
};

describe("choosing the key that checks stored checkpoints", () => {
  it("refuses a signer that can't check its own checkpoints, unless a log verifier is given", () => {
    expect(() => createAppender({ driver: createMemoryDriver(), signer: withoutVerifier() })).toThrow(
      new Error("invalid appender options: logVerifier: the signer can't check its own checkpoints, so pass logVerifier"),
    );
    expect(() => createAppender({ driver: createMemoryDriver(), signer: withoutVerifier(), logVerifier: logVerifier() }).shutdown()).not.toThrow();
  });

  it("refuses a log verifier for a different key", () => {
    expect(() => createAppender({ driver: createMemoryDriver(), signer: logSigner(), logVerifier: verifierFor(SECOND_LOG_VKEY) })).toThrow(
      new Error(`invalid appender options: logVerifier: logVerifier must be for the signer's key, ${LOG_KEY_NAME}+${logVerifier().keyId.toString(16).padStart(8, "0")}`),
    );
  });
});

describe("trusting a stored checkpoint only if this log signed it", () => {
  it("refuses an unsigned checkpoint in storage, even one for the empty tree", async () => {
    const driver = await publishedLog();
    const unsigned = entry(`${formatCheckpoint({ origin: LOG_KEY_NAME, size: 0n, rootHash: rootHash([]), extensions: [] })}\n`);
    await driver.writeCheckpoint(unsigned, await driver.readCheckpoint());
    const errors = await errorsOnRestart(driver);
    expect(errors[0]).toMatch(/^the stored checkpoint isn't signed by this log's key: /);
    expect(await driver.readCheckpoint()).toEqual(unsigned);
  });

  it("refuses a checkpoint signed by another key with the same name", async () => {
    const driver = await publishedLog();
    const forged = await signNote({
      text: formatCheckpoint({ origin: LOG_KEY_NAME, size: 0n, rootHash: rootHash([]), extensions: [] }),
      signers: [signerFor(SECOND_LOG_SKEY)],
    });
    if (!forged.ok) throw new Error(forged.error);
    await driver.writeCheckpoint(entry(forged.value), await driver.readCheckpoint());
    const errors = await errorsOnRestart(driver);
    expect(errors[0]).toMatch(/^the stored checkpoint isn't signed by this log's key: /);
    expect(await driver.readCheckpoint()).toEqual(entry(forged.value));
  });
});
