import {
  decodeBase64,
  generateCosignerKey,
  parseCosignerKey,
  parseCosignerVerifierKey,
  type NoteVerifier,
} from "@tessellog/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createMemoryWitnessStore,
  createWitness,
  createWitnessClient,
  type Witness,
  type WitnessStore,
} from "../src/index.js";
import {
  addCheckpointBody,
  logVerifier,
  ORIGIN,
  proofLines,
  signedCheckpoint,
  witnessCosigner,
  witnessVerifier,
} from "./fixtures/log.js";

const PREFIX = "https://witness.example/submit";

afterEach(() => {
  vi.unstubAllGlobals();
});

const witnessWith = (store: WitnessStore = createMemoryWitnessStore()): Witness =>
  createWitness({
    cosigners: [witnessCosigner()],
    logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }],
    store,
  });

const fetchTo =
  (witness: Witness, requested: string[] = []): typeof fetch =>
  async (input, init) => {
    requested.push(new Request(input).url);
    return witness.handle(new Request(input, init));
  };

const proofTo =
  (size: number, requestedFrom: bigint[] = []) =>
  async (oldSize: bigint): Promise<readonly Uint8Array[]> => {
    requestedFrom.push(oldSize);
    return proofLines(Number(oldSize), size).map((line) => decodeBase64(line) ?? new Uint8Array());
  };

const clientFor = (witness: Witness, verifier: NoteVerifier = witnessVerifier(), requested: string[] = []) =>
  createWitnessClient({ url: PREFIX, verifier, fetch: fetchTo(witness, requested) });

const submit = async (client: ReturnType<typeof clientFor>, size: number, requestedFrom: bigint[] = []) =>
  client.addCheckpoint({
    checkpoint: await signedCheckpoint({ size }),
    size: BigInt(size),
    proof: proofTo(size, requestedFrom),
  });

describe("submitting checkpoints to a witness", () => {
  it("returns the witness's verified cosignature", async () => {
    const result = await submit(clientFor(witnessWith()), 5);
    expect(result.ok && result.value).toMatch(/^— WitnessOne [A-Za-z0-9+/=]+\n$/);
  });

  it("returns a verified ML-DSA-44 cosignature from a post-quantum witness", async () => {
    const keys = generateCosignerKey({ name: "pq.witness.example", algorithm: "ml-dsa-44" });
    const cosigner = keys.ok ? parseCosignerKey(keys.value.signerKey) : keys;
    const verifier = keys.ok ? parseCosignerVerifierKey(keys.value.verifierKey) : keys;
    if (!cosigner.ok || !verifier.ok) throw new Error("ML-DSA-44 witness keys did not parse");
    const witness = createWitness({
      cosigners: [cosigner.value],
      logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }],
      store: createMemoryWitnessStore(),
    });
    const result = await submit(clientFor(witness, verifier.value), 5);
    const signature = result.ok ? decodeBase64(result.value.trim().split(" ")[2] ?? "") : undefined;
    expect(result.ok && result.value.startsWith("— pq.witness.example ")).toBe(true);
    expect(signature?.length).toBe(4 + 8 + 2420);
  });

  it("posts to add-checkpoint under the submission prefix", async () => {
    const requested: string[] = [];
    await submit(clientFor(witnessWith(), witnessVerifier(), requested), 5);
    expect(requested).toEqual([`${PREFIX}/add-checkpoint`]);
  });

  it("accepts a submission prefix that already ends with a slash", async () => {
    const requested: string[] = [];
    const client = createWitnessClient({
      url: `${PREFIX}/`,
      verifier: witnessVerifier(),
      fetch: fetchTo(witnessWith(), requested),
    });
    await submit(client, 5);
    expect(requested).toEqual([`${PREFIX}/add-checkpoint`]);
  });

  it("uses the global fetch when none is given", async () => {
    vi.stubGlobal("fetch", fetchTo(witnessWith()));
    const result = await submit(createWitnessClient({ url: PREFIX, verifier: witnessVerifier() }), 5);
    expect(result.ok).toBe(true);
  });

  it("proves later checkpoints from the size the witness last cosigned", async () => {
    const client = clientFor(witnessWith());
    const requestedFrom: bigint[] = [];
    await submit(client, 5);
    const result = await submit(client, 300, requestedFrom);
    expect(result.ok).toBe(true);
    expect(requestedFrom).toEqual([5n]);
  });

  it("retries from the witness's size after a conflict", async () => {
    const witness = witnessWith();
    await witness.handle(
      new Request(`${PREFIX}/add-checkpoint`, { method: "POST", body: await addCheckpointBody(0, { size: 5 }) }),
    );
    const requestedFrom: bigint[] = [];
    const result = await submit(clientFor(witness), 10, requestedFrom);
    expect(result.ok).toBe(true);
    expect(requestedFrom).toEqual([5n]);
  });
});

describe("resuming after another client advanced the witness", () => {
  it("retries from the reported size when the witness already cosigned this very checkpoint", async () => {
    const witness = witnessWith();
    await submit(clientFor(witness), 5);
    const requestedFrom: bigint[] = [];
    const result = await submit(clientFor(witness), 5, requestedFrom);
    expect(result.ok).toBe(true);
    expect(requestedFrom).toEqual([5n]);
  });
});

describe("failing to obtain a cosignature", () => {
  it("gives up when the witness conflicts twice", async () => {
    let size = 0n;
    const shifting: WitnessStore = {
      latest: async () => {
        size += 1n;
        return { size, rootHash: new Uint8Array(32) };
      },
      advance: async () => false,
    };
    expect(await submit(clientFor(witnessWith(shifting)), 10)).toEqual({
      ok: false,
      error: "witness WitnessOne kept reporting a different size",
    });
  });

  it("refuses to roll the witness back when it has cosigned a larger tree", async () => {
    const witness = witnessWith();
    await submit(clientFor(witness), 10);
    expect(await submit(clientFor(witness), 5)).toEqual({
      ok: false,
      error: "witness WitnessOne has cosigned a larger tree (10) than this checkpoint (5)",
    });
  });

  it("reports the witness's status when it refuses the checkpoint", async () => {
    const strangers = createWitness({ cosigners: [witnessCosigner()], logs: [], store: createMemoryWitnessStore() });
    expect(await submit(clientFor(strangers), 5)).toEqual({
      ok: false,
      error: "witness WitnessOne refused the checkpoint with status 404: unknown log PeterNeumann",
    });
  });

  it("rejects cosignatures that do not verify with the witness's key", async () => {
    expect(await submit(clientFor(witnessWith(), logVerifier()), 5)).toEqual({
      ok: false,
      error: "witness PeterNeumann returned no valid cosignature",
    });
  });

  it("reports a witness that cannot be reached", async () => {
    const client = createWitnessClient({
      url: PREFIX,
      verifier: witnessVerifier(),
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(await submit(client, 5)).toEqual({ ok: false, error: "witness WitnessOne is unreachable: fetch failed" });
  });

  it.each(["banana\n", "-3\n", "5x\n", "\n"])("reports a conflict whose body %j is not a size", async (body) => {
    const client = createWitnessClient({
      url: PREFIX,
      verifier: witnessVerifier(),
      fetch: async () => new Response(body, { status: 409, headers: { "content-type": "text/x.tlog.size" } }),
    });
    expect(await submit(client, 5)).toEqual({
      ok: false,
      error: `witness WitnessOne reported a conflict without a valid size: ${body}`,
    });
  });
});

describe("talking to a witness that misbehaves", () => {
  const submission = async () => ({ checkpoint: await signedCheckpoint({ size: 1 }), size: 1n, proof: async () => [] });

  it("refuses a reply larger than its limit", async () => {
    const client = createWitnessClient({
      url: PREFIX,
      verifier: witnessVerifier(),
      maxReplyBytes: 1024,
      fetch: async () => new Response("x".repeat(2048)),
    });
    expect(await client.addCheckpoint(await submission())).toEqual({
      ok: false,
      error: `witness ${witnessVerifier().name} sent a reply larger than 1024 bytes`,
    });
  });

  it("passes the caller's abort signal to the request, so a timeout cancels it", async () => {
    const seen: (AbortSignal | null | undefined)[] = [];
    const client = createWitnessClient({
      url: PREFIX,
      verifier: witnessVerifier(),
      fetch: async (_, init) => {
        seen.push(init?.signal);
        throw new Error("cancelled");
      },
    });
    const controller = new AbortController();
    await client.addCheckpoint(await submission(), { signal: controller.signal });
    expect(seen).toEqual([controller.signal]);
  });
});

describe("refusing redirects from a witness", () => {
  it("asks fetch not to follow redirects, and reports a redirect without its body", async () => {
    const calls: (RequestInit | undefined)[] = [];
    const client = createWitnessClient({
      url: PREFIX,
      verifier: witnessVerifier(),
      fetch: async (_input, init) => {
        calls.push(init);
        return new Response("internal details", { status: 307, headers: { location: "http://169.254.169.254/" } });
      },
    });
    const result = await submit(client, 5);
    expect(result).toEqual({ ok: false, error: "witness WitnessOne answered with a redirect (status 307), which it must not do" });
    expect(calls.map((init) => init?.redirect)).toEqual(["error"]);
  });
});
