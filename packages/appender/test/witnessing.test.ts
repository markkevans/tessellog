import {
  openCheckpoint,
  parseCosignerKey,
  parseCosignerVerifierKey,
  parsePolicy,
  type NoteVerifier,
  type Policy,
} from "@tessellog/core";
import { createMemoryWitnessStore, createWitness, type Witness } from "@tessellog/witness";
import { describe, expect, it, vi } from "vitest";
import {
  createAppender,
  createMemoryDriver,
  type Appender,
  type AppenderOptions,
} from "../src/index.js";
import {
  LOG_KEY_NAME,
  logSigner,
  logVerifier,
  WITNESS_ONE_COSIGNATURE_VKEY,
  WITNESS_ONE_COSIGNER_SKEY,
  WITNESS_TWO_COSIGNATURE_VKEY,
  WITNESS_TWO_COSIGNER_SKEY,
} from "./fixtures/keys.js";

const W1_URL = "https://w1.example/submit";
const W2_URL = "https://w2.example/submit";

const required = <T>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const policyOf = (text: string): Policy => required(parsePolicy(text));

const witnessFor = (skey: string, knowsLog = true): Witness =>
  createWitness({
    cosigners: [required(parseCosignerKey(skey))],
    logs: knowsLog ? [{ origin: LOG_KEY_NAME, verifiers: [logVerifier()] }] : [],
    store: createMemoryWitnessStore(),
  });

const routeTo =
  (witnesses: Readonly<Record<string, Witness>>): typeof fetch =>
  async (input, init) => {
    const url = new Request(input).url;
    const witness = Object.entries(witnesses).find(([prefix]) => url.startsWith(prefix))?.[1];
    return witness === undefined ? new Response(null, { status: 404 }) : witness.handle(new Request(url, init));
  };

const recording = (inner: typeof fetch, bodies: string[]): typeof fetch => async (input, init) => {
  bodies.push(typeof init?.body === "string" ? init.body : "");
  return inner(input, init);
};

const oldSizesOf = (bodies: readonly string[]): readonly string[] => bodies.map((body) => body.split("\n")[0] ?? "");

const witnessVerifiers = (): readonly NoteVerifier[] => [
  required(parseCosignerVerifierKey(WITNESS_ONE_COSIGNATURE_VKEY)),
  required(parseCosignerVerifierKey(WITNESS_TWO_COSIGNATURE_VKEY)),
];

const appenderWith = (overrides: Partial<AppenderOptions>): Appender =>
  createAppender({ driver: createMemoryDriver(), signer: logSigner(), batching: { maxSize: 1 }, ...overrides });

const openedPublished = async (appender: Appender) => {
  const message = await appender.reader.readCheckpoint();
  return message === undefined
    ? undefined
    : required(await openCheckpoint({ message, origin: LOG_KEY_NAME, logVerifier: logVerifier(), otherVerifiers: witnessVerifiers() }));
};

const cosignersOfPublished = async (appender: Appender): Promise<readonly string[] | undefined> =>
  (await openedPublished(appender))?.note.verifiedSignatures.map(({ name }) => name).filter((name) => name !== LOG_KEY_NAME);

const oneWitnessPolicy = () =>
  policyOf(`witness W1 ${WITNESS_ONE_COSIGNATURE_VKEY} ${W1_URL}\nquorum W1`);

const twoWitnessPolicy = () =>
  policyOf(
    `witness W1 ${WITNESS_ONE_COSIGNATURE_VKEY} ${W1_URL}\nwitness W2 ${WITNESS_TWO_COSIGNATURE_VKEY} ${W2_URL}\ngroup both all W1 W2\nquorum both`,
  );

describe("publishing witnessed checkpoints", () => {
  it("publishes a checkpoint carrying the quorum's cosignature", async () => {
    const appender = appenderWith({
      witnessing: { policy: oneWitnessPolicy(), fetch: routeTo({ [W1_URL]: witnessFor(WITNESS_ONE_COSIGNER_SKEY) }) },
    });
    await appender.add(new TextEncoder().encode("a"));
    await appender.shutdown();
    expect(await cosignersOfPublished(appender)).toEqual(["WitnessOne"]);
  });

  it("collects every witness a group quorum needs", async () => {
    const appender = appenderWith({
      witnessing: {
        policy: twoWitnessPolicy(),
        fetch: routeTo({
          [W1_URL]: witnessFor(WITNESS_ONE_COSIGNER_SKEY),
          [W2_URL]: witnessFor(WITNESS_TWO_COSIGNER_SKEY),
        }),
      },
    });
    await appender.shutdown();
    expect([...((await cosignersOfPublished(appender)) ?? [])].sort()).toEqual(["WitnessOne", "x1.example/w"]);
  });

  it("after a restart, learns a witness's size from its conflict and proves from there", async () => {
    const driver = createMemoryDriver();
    const witness = routeTo({ [W1_URL]: witnessFor(WITNESS_ONE_COSIGNER_SKEY) });
    const firstBodies: string[] = [];
    const first = appenderWith({ driver, witnessing: { policy: oneWitnessPolicy(), fetch: recording(witness, firstBodies) } });
    await Promise.all(Array.from({ length: 300 }, (_, i) => first.add(new TextEncoder().encode(`e${i}`))));
    await first.shutdown();
    expect(await cosignersOfPublished(first)).toEqual(["WitnessOne"]);
    const secondBodies: string[] = [];
    const second = appenderWith({ driver, witnessing: { policy: oneWitnessPolicy(), fetch: recording(witness, secondBodies) } });
    await second.add(new TextEncoder().encode("one more"));
    await second.shutdown();
    expect((await openedPublished(second))?.checkpoint.size).toBe(301n);
    expect(await cosignersOfPublished(second)).toEqual(["WitnessOne"]);
    expect({ first: oldSizesOf(firstBodies), second: oldSizesOf(secondBodies) }).toEqual({
      first: ["old 0", "old 0"],
      second: ["old 0", "old 300"],
    });
  });

  it("contacts only the witnesses its quorum refers to", async () => {
    const urls: string[] = [];
    const witnesses = routeTo({
      [W1_URL]: witnessFor(WITNESS_ONE_COSIGNER_SKEY),
      [W2_URL]: witnessFor(WITNESS_TWO_COSIGNER_SKEY),
    });
    const appender = appenderWith({
      witnessing: {
        policy: policyOf(
          `witness W1 ${WITNESS_ONE_COSIGNATURE_VKEY} ${W1_URL}\nwitness W2 ${WITNESS_TWO_COSIGNATURE_VKEY} ${W2_URL}\nquorum W1`,
        ),
        fetch: async (input, init) => {
          urls.push(new Request(input).url);
          return witnesses(input, init);
        },
      },
    });
    await appender.add(new TextEncoder().encode("a"));
    await appender.shutdown();
    expect({ urls: [...new Set(urls)], cosigners: await cosignersOfPublished(appender) }).toEqual({
      urls: [`${W1_URL}/add-checkpoint`],
      cosigners: ["WitnessOne"],
    });
  });

  it("contacts no witnesses under quorum none, even ones the policy lists", async () => {
    const bodies: string[] = [];
    const appender = appenderWith({
      witnessing: {
        policy: policyOf(`witness W1 ${WITNESS_ONE_COSIGNATURE_VKEY} ${W1_URL}\nquorum none`),
        fetch: recording(routeTo({ [W1_URL]: witnessFor(WITNESS_ONE_COSIGNER_SKEY) }), bodies),
      },
    });
    await appender.add(new TextEncoder().encode("a"));
    await appender.shutdown();
    expect({ bodies, cosigners: await cosignersOfPublished(appender) }).toEqual({ bodies: [], cosigners: [] });
  });
});

describe("withholding unwitnessed checkpoints", () => {
  it("publishes nothing when the quorum is not met", async () => {
    const reported: unknown[] = [];
    const appender = appenderWith({
      witnessing: {
        policy: twoWitnessPolicy(),
        fetch: routeTo({ [W1_URL]: witnessFor(WITNESS_ONE_COSIGNER_SKEY), [W2_URL]: witnessFor(WITNESS_TWO_COSIGNER_SKEY, false) }),
      },
      onError: (error) => {
        reported.push(error);
      },
    });
    await appender.shutdown();
    expect(await appender.reader.readCheckpoint()).toBeUndefined();
    expect(String(reported.at(-1))).toContain("witness policy not satisfied");
  });

  it("says when no witness cosigned at all", async () => {
    const reported: unknown[] = [];
    const appender = appenderWith({
      witnessing: { policy: oneWitnessPolicy(), fetch: routeTo({ [W1_URL]: witnessFor(WITNESS_ONE_COSIGNER_SKEY, false) }) },
      onError: (error) => {
        reported.push(error);
      },
    });
    await appender.shutdown();
    expect(String(reported.at(-1))).toContain("witness policy not satisfied: cosigned by no witnesses");
  });

  it("publishes without the quorum when configured to fail open", async () => {
    const appender = appenderWith({
      witnessing: { policy: twoWitnessPolicy(), failOpen: true, fetch: routeTo({ [W1_URL]: witnessFor(WITNESS_ONE_COSIGNER_SKEY) }) },
    });
    await appender.shutdown();
    expect(await cosignersOfPublished(appender)).toEqual(["WitnessOne"]);
  });

  it("cancels the request to a witness that doesn't answer within the timeout", async () => {
    const cancelled: boolean[] = [];
    const appender = appenderWith({
      checkpointInterval: 10,
      witnessing: {
        policy: oneWitnessPolicy(),
        timeout: 50,
        fetch: (_, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              cancelled.push(true);
              reject(new Error("cancelled"));
            });
          }),
      },
      onError: () => undefined,
    });
    await vi.waitFor(() => expect(cancelled.length).toBeGreaterThan(0));
    await appender.shutdown();
  });

  it("counts a witness whose response breaks off as not cosigning", async () => {
    const reported: unknown[] = [];
    const brokenBody = (): ReadableStream<Uint8Array> =>
      new ReadableStream({
        start: (controller) => {
          controller.error(new Error("connection reset"));
        },
      });
    const appender = appenderWith({
      witnessing: {
        policy: oneWitnessPolicy(),
        fetch: async () => new Response(brokenBody()),
      },
      onError: (error) => {
        reported.push(error);
      },
    });
    await appender.shutdown();
    expect(await appender.reader.readCheckpoint()).toBeUndefined();
    expect(String(reported.at(-1))).toContain("witness policy not satisfied: cosigned by no witnesses");
  });

  it("gives up on a witness that does not answer in time", async () => {
    const appender = appenderWith({
      witnessing: {
        policy: oneWitnessPolicy(),
        timeout: 10,
        failOpen: true,
        fetch: () => new Promise<Response>(() => undefined),
      },
    });
    await appender.shutdown();
    expect(await cosignersOfPublished(appender)).toEqual([]);
  });

  it("refuses a policy witness with no URL to submit to", () => {
    expect(() =>
      appenderWith({ witnessing: { policy: policyOf(`witness W1 ${WITNESS_ONE_COSIGNATURE_VKEY}\nquorum W1`) } }),
    ).toThrow("witness W1 has no URL to submit checkpoints to");
  });
});
