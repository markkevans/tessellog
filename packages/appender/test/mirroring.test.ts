import { encodeBundle, generateCosignerKey, openNote, parseCosignerKey, parseCosignerVerifierKey, type NoteVerifier } from "@tessellog/core";
import { createMemoryMirrorStore, createMirror, type Mirror } from "@tessellog/witness";
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createAppender, createMemoryDriver, tlogTilesLayout, type Appender, type AppenderOptions, type LogDriver } from "../src/index.js";
import { LOG_KEY_NAME, logSigner, logVerifier } from "./fixtures/keys.js";

const MIRROR_URL = "https://mirror.example/m1";
const MIRROR_SEED = Uint8Array.from({ length: 32 }, (_, i) => 50 + i);
const ORIGIN_HASH = createHash("sha256").update(LOG_KEY_NAME).digest("hex");

const required = <T>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const mirrorKeys = () => required(generateCosignerKey({ name: "mirror.example/m1", algorithm: "ed25519", seed: MIRROR_SEED }));
const mirrorVerifier = (): NoteVerifier => required(parseCosignerVerifierKey(mirrorKeys().verifierKey));

const newMirror = (logs: readonly string[] = [LOG_KEY_NAME]): Mirror =>
  createMirror({
    cosigners: [required(parseCosignerKey(mirrorKeys().signerKey))],
    logs: logs.map((origin) => ({ origin, verifiers: [logVerifier()] })),
    store: createMemoryMirrorStore(),
  });

const urlOf = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : input.toString());

const routeTo =
  (mirror: Mirror): typeof fetch =>
  async (input, init) =>
    mirror.handle(new Request(urlOf(input).replace(MIRROR_URL, "https://mirror.example"), init));

const appenderWith = (overrides: Partial<AppenderOptions>): Appender =>
  createAppender({ driver: createMemoryDriver(), signer: logSigner(), batching: { maxSize: 1000, maxAge: 0 }, checkpointInterval: 10, ...overrides });

const mirroredSize = async (mirror: Mirror): Promise<string | undefined> => {
  const reply = await mirror.handle(new Request(`https://mirror.example/${ORIGIN_HASH}/checkpoint`));
  return reply.ok ? (await reply.text()).split("\n")[1] : undefined;
};

const addEntries = (appender: Appender, from: number, count: number): Promise<readonly bigint[]> =>
  Promise.all(Array.from({ length: count }, async (_, i) => (await appender.add(new TextEncoder().encode(`entry ${from + i}`))).index));

describe("pushing published checkpoints to mirrors", () => {
  it("pushes each published checkpoint and its entries, so the mirror serves the log with its cosignature", async () => {
    const mirror = newMirror();
    const appender = appenderWith({ mirroring: { mirrors: [{ url: MIRROR_URL, verifier: mirrorVerifier() }], fetch: routeTo(mirror) } });
    try {
      await addEntries(appender, 0, 300);
      await vi.waitFor(async () => expect(await mirroredSize(mirror)).toBe("300"));
      await addEntries(appender, 300, 300);
      await vi.waitFor(async () => expect(await mirroredSize(mirror)).toBe("600"));
      const served = await mirror.handle(new Request(`https://mirror.example/${ORIGIN_HASH}/checkpoint`));
      const opened = required(await openNote({ message: new Uint8Array(await served.arrayBuffer()), verifiers: [logVerifier(), mirrorVerifier()] }));
      expect(opened.verifiedSignatures.map(({ name }) => name)).toEqual([LOG_KEY_NAME, "mirror.example/m1"]);
      const published = new TextDecoder().decode(await appender.reader.readCheckpoint());
      expect(published).not.toContain("mirror.example/m1");
    } finally {
      await appender.shutdown();
    }
  });

  it("reports a mirror that refuses the log through onError and keeps publishing", async () => {
    const errors: unknown[] = [];
    const appender = appenderWith({
      mirroring: { mirrors: [{ url: MIRROR_URL, verifier: mirrorVerifier() }], fetch: routeTo(newMirror(["example.com/other"])) },
      onError: (error) => errors.push(error),
    });
    try {
      const [index = 0n] = await addEntries(appender, 0, 1);
      await appender.awaitPublication(index);
      await vi.waitFor(() =>
        expect(errors).toContainEqual(new Error(`mirror mirror.example/m1 refused the checkpoint with status 404: unknown log ${LOG_KEY_NAME}`)),
      );
    } finally {
      await appender.shutdown();
    }
  });

  it("pushes only the newest checkpoint once a slow mirror is free", async () => {
    const mirror = newMirror();
    const checkpointSizes: string[] = [];
    const held: { release: () => void } = { release: () => undefined };
    const gate = new Promise<void>((resolve) => {
      held.release = resolve;
    });
    const slow: typeof fetch = async (input, init) => {
      if (urlOf(input).endsWith("/add-checkpoint")) {
        const lines = (typeof init?.body === "string" ? init.body : "").split("\n");
        checkpointSizes.push(lines[lines.indexOf(LOG_KEY_NAME) + 1] ?? "");
        if (checkpointSizes.length === 1) {
          await gate;
        }
      }
      return routeTo(mirror)(input, init);
    };
    const appender = appenderWith({ mirroring: { mirrors: [{ url: MIRROR_URL, verifier: mirrorVerifier() }], fetch: slow } });
    try {
      await appender.awaitPublication((await addEntries(appender, 0, 1))[0] ?? 0n);
      await appender.awaitPublication((await addEntries(appender, 1, 1))[0] ?? 0n);
      await appender.awaitPublication((await addEntries(appender, 2, 1))[0] ?? 0n);
      held.release();
      await vi.waitFor(async () => expect(await mirroredSize(mirror)).toBe("3"));
      expect(checkpointSizes).toEqual(["0", "3"]);
    } finally {
      await appender.shutdown();
    }
  });

  it("abandons a push in progress when the appender shuts down", async () => {
    const signals: AbortSignal[] = [];
    const hanging: typeof fetch = async (_input, init) =>
      new Promise((_, reject) => {
        const signal = init?.signal ?? undefined;
        if (signal !== undefined) {
          signals.push(signal);
          signal.addEventListener("abort", () => reject(new Error("aborted")));
        }
      });
    const errors: unknown[] = [];
    const appender = appenderWith({
      mirroring: { mirrors: [{ url: MIRROR_URL, verifier: mirrorVerifier() }], fetch: hanging },
      onError: (error) => errors.push(error),
    });
    await appender.awaitPublication((await addEntries(appender, 0, 1))[0] ?? 0n);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    await appender.shutdown();
    expect(signals.map(({ aborted }) => aborted)).toEqual([true]);
    expect(errors).toEqual([]);
  });
});

describe("failing to read the log for a mirror", () => {
  const withBundles = (bundle: (stored: Uint8Array | undefined) => Uint8Array | undefined): LogDriver => {
    const driver = createMemoryDriver();
    return { ...driver, readEntryBundle: async (address) => bundle(await driver.readEntryBundle(address)) };
  };

  it.each([
    { problem: "missing", bundle: () => undefined, error: "missing entry bundle tile/entries/000.p/1" },
    {
      problem: "undecodable",
      bundle: () => Uint8Array.of(0, 9),
      error: "corrupt entry bundle tile/entries/000.p/1: entry at offset 0 needs 9 bytes but 0 remain",
    },
    {
      problem: "short",
      bundle: () => encodeBundle([]),
      error: "the stored entry bundle tile/entries/000.p/1 holds 0 entries, not 1: has storage been altered?",
    },
  ])("reports an entry bundle that is $problem", async ({ bundle, error }) => {
    const errors: unknown[] = [];
    const appender = appenderWith({
      driver: withBundles(bundle),
      mirroring: { mirrors: [{ url: MIRROR_URL, verifier: mirrorVerifier() }], fetch: routeTo(newMirror()) },
      onError: (failure) => errors.push(failure),
    });
    try {
      await appender.awaitPublication((await addEntries(appender, 0, 1))[0] ?? 0n);
      await vi.waitFor(() => expect(errors).toContainEqual(new Error(error)));
    } finally {
      await appender.shutdown();
    }
  });
});

describe("choosing mirrors", () => {
  it("refuses mirroring for a log whose entries aren't tlog-tiles entries", () => {
    expect(() =>
      appenderWith({
        layout: { ...tlogTilesLayout, leafHash: () => new Uint8Array(32) },
        mirroring: { mirrors: [{ url: MIRROR_URL, verifier: mirrorVerifier() }] },
      }),
    ).toThrow("mirroring needs the tlog-tiles entry layout: a tlog-mirror stores tlog-tiles entries");
  });
});
