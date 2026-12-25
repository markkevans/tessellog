import { openNote, signNote, type NoteSigner } from "@tessellog/core";
import { serveNode } from "@tessellog/http/node";
import { describe, expect, it, vi } from "vitest";
import {
  createMemoryWitnessStore,
  createWitness,
  type Witness,
  type WitnessStore,
} from "../src/index.js";
import {
  addCheckpointBody,
  logSigner,
  logVerifier,
  ORIGIN,
  otherSigner,
  proofLines,
  signedCheckpoint,
  witnessCosigner,
  witnessVerifier,
} from "./fixtures/log.js";

const URL_BASE = "https://witness.example/submit";
const HASH_32_BYTES = Buffer.alloc(32).toString("base64");
const HASH_31_BYTES = Buffer.alloc(31).toString("base64");

const newWitness = (): Witness =>
  createWitness({
    cosigners: [witnessCosigner()],
    logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }],
    store: createMemoryWitnessStore(),
  });

const submit = (witness: Witness, body: string, path = "/add-checkpoint", method = "POST") =>
  witness.handle(new Request(`${URL_BASE}${path}`, { method, body: method === "POST" ? body : null }));

const expectRefusal = async (response: Response, status: number, error: string): Promise<void> => {
  expect({ status: response.status, contentType: response.headers.get("content-type"), body: await response.text() }).toEqual({
    status,
    contentType: "text/plain; charset=utf-8",
    body: error,
  });
};

const cosignedAndVerifies = async (response: Response, size: number): Promise<boolean> => {
  const lines = await response.text();
  const opened = await openNote({
    message: new TextEncoder().encode(`${(await signedCheckpoint({ size })).split("\n\n")[0]}\n\n${lines}`),
    verifiers: [witnessVerifier()],
  });
  return opened.ok && opened.value.verifiedSignatures.length === 1;
};

describe("cosigning checkpoints (tlog-witness add-checkpoint)", () => {
  it("cosigns the first checkpoint it sees for a log", async () => {
    const response = await submit(newWitness(), await addCheckpointBody(0, { size: 5 }));
    expect(response.status).toBe(200);
    expect(await cosignedAndVerifies(response, 5)).toBe(true);
  });

  it("cosigns a checkpoint proven consistent with the last one it cosigned", async () => {
    const witness = newWitness();
    await submit(witness, await addCheckpointBody(0, { size: 5 }));
    const response = await submit(witness, await addCheckpointBody(5, { size: 300 }));
    expect(response.status).toBe(200);
    expect(await cosignedAndVerifies(response, 300)).toBe(true);
  });

  it("cosigns from an old size of more than one digit", async () => {
    const witness = newWitness();
    await submit(witness, await addCheckpointBody(0, { size: 10 }));
    const response = await submit(witness, await addCheckpointBody(10, { size: 300 }));
    expect(response.status).toBe(200);
    expect(await cosignedAndVerifies(response, 300)).toBe(true);
  });

  it("cosigns the same checkpoint again", async () => {
    const witness = newWitness();
    await submit(witness, await addCheckpointBody(0, { size: 5 }));
    expect((await submit(witness, await addCheckpointBody(5, { size: 5 }))).status).toBe(200);
  });
});

describe("refusing checkpoints (tlog-witness add-checkpoint)", () => {
  it("reports its own size when the old size does not match", async () => {
    const witness = newWitness();
    await submit(witness, await addCheckpointBody(0, { size: 5 }));
    const response = await submit(witness, await addCheckpointBody(3, { size: 10 }));
    expect(response.status).toBe(409);
    expect(response.headers.get("content-type")).toBe("text/x.tlog.size");
    expect(await response.text()).toBe("5\n");
  });

  it("lets exactly one of two racing submissions from the same size win", async () => {
    const witness = newWitness();
    const [a, b] = await Promise.all([
      submit(witness, await addCheckpointBody(0, { size: 5 })),
      submit(witness, await addCheckpointBody(0, { size: 7 })),
    ]);
    expect([a?.status, b?.status].sort()).toEqual([200, 409]);
  });

  it.each<[string, () => Promise<string>, string]>([
    ["an old size larger than the checkpoint", async () => addCheckpointBody(6, { size: 5 }, []), "old size is larger than the checkpoint"],
    ["no blank line before the checkpoint", async () => `old 0\n${await signedCheckpoint({ size: 5 })}`, "malformed old size or consistency proof"],
    ["no old size line before the blank line", async () => `\n\n${await signedCheckpoint({ size: 5 })}`, "malformed old size or consistency proof"],
    ["an old line that is not canonical", async () => (await addCheckpointBody(0, { size: 5 })).replace("old 0", "old 00"), "malformed old size or consistency proof"],
    ["an old line with text before it", async () => (await addCheckpointBody(0, { size: 5 })).replace("old 0", "xold 0"), "malformed old size or consistency proof"],
    ["a proof line that is not base64", async () => addCheckpointBody(0, { size: 5 }, ["not*base64"]), "malformed old size or consistency proof"],
    ["a proof line that is not a 32-byte hash", async () => addCheckpointBody(5, { size: 10 }, [HASH_31_BYTES]), "malformed old size or consistency proof"],
    [
      "more than 63 proof lines",
      async () => addCheckpointBody(5, { size: 10 }, Array.from({ length: 64 }, () => HASH_32_BYTES)),
      "malformed old size or consistency proof",
    ],
    [
      "a signed note that is not a checkpoint",
      async () => {
        const signed = await signNote({ text: `${ORIGIN}\nnot a size\n`, signers: [logSigner()] });
        return `old 0\n\n${signed.ok ? signed.value : ""}`;
      },
      "checkpoint size not a size is not a canonical uint64",
    ],
  ])("rejects %s as a bad request", async (_, body, error) => {
    await expectRefusal(await submit(newWitness(), await body()), 400, error);
  });

  it.each<[string, () => Promise<Uint8Array<ArrayBuffer>>]>([
    ["before the blank line", async () => Uint8Array.of(0xff, 0x0a, 0x0a)],
    [
      "in the checkpoint section",
      async () => {
        const body = new TextEncoder().encode(await addCheckpointBody(0, { size: 5 }));
        const split = body.findIndex((byte, i) => byte === 0x0a && body[i + 1] === 0x0a) + 2;
        return Uint8Array.of(...body.subarray(0, split), 0xff, ...body.subarray(split));
      },
    ],
  ])("rejects a body that is not UTF-8 %s as a bad request", async (_, body) => {
    const response = await newWitness().handle(
      new Request(`${URL_BASE}/add-checkpoint`, { method: "POST", body: await body() }),
    );
    await expectRefusal(response, 400, "request must hold an old size, a proof and a checkpoint");
  });

  it("parses 63 well-formed proof lines and judges the proof itself", async () => {
    const witness = newWitness();
    await submit(witness, await addCheckpointBody(0, { size: 5 }));
    const response = await submit(witness, await addCheckpointBody(5, { size: 10 }, Array.from({ length: 63 }, () => HASH_32_BYTES)));
    await expectRefusal(response, 422, "consistency proof has 63 hashes, want 5");
  });

  it("rejects a body with no blank line at all as a bad request", async () => {
    await expectRefusal(await submit(newWitness(), "old 0\n"), 400, "request must hold an old size, a proof and a checkpoint");
  });

  it("rejects a checkpoint section that is not a well-formed note as a bad request", async () => {
    const unsigned = (await signedCheckpoint({ size: 5 })).split("\n\n")[0] ?? "";
    await expectRefusal(await submit(newWitness(), `old 0\n\n${unsigned}\n`), 400, "malformed note");
  });

  it("does not know logs it is not configured for", async () => {
    const body = (await addCheckpointBody(0, { size: 5 })).replace(/^PeterNeumann$/m, "elsewhere.org/log");
    await expectRefusal(await submit(newWitness(), body), 404, "unknown log elsewhere.org/log");
  });

  it("refuses a checkpoint no trusted log key signed", async () => {
    await expectRefusal(await submit(newWitness(), await addCheckpointBody(0, { size: 5, signer: otherSigner() })), 403, "note has no verifiable signatures");
  });

  it("refuses a checkpoint whose trusted signature does not verify", async () => {
    const body = (await addCheckpointBody(0, { size: 5 })).replace(/\n5\n/, "\n6\n");
    await expectRefusal(await submit(newWitness(), body), 403, "invalid signature for key PeterNeumann+c74f20a3");
  });

  it.each<[string, (witness: Witness) => Promise<Response>, string]>([
    [
      "a consistency proof that does not verify",
      async (witness) => {
        await submit(witness, await addCheckpointBody(0, { size: 5 }));
        return submit(witness, await addCheckpointBody(5, { size: 10, label: "forked" }, proofLines(5, 10)));
      },
      "calculated root does not match expected root",
    ],
    [
      "a proof sent with an old size of zero",
      async (witness) => submit(witness, await addCheckpointBody(0, { size: 5 }, proofLines(2, 5))),
      "no proof is needed from an old size of zero",
    ],
    [
      "the same size with a different root",
      async (witness) => {
        await submit(witness, await addCheckpointBody(0, { size: 5 }));
        return submit(witness, await addCheckpointBody(5, { size: 5, label: "forked" }, []));
      },
      "calculated root does not match expected root",
    ],
    [
      "an empty checkpoint without the empty root",
      async (witness) => {
        const signed = await signNote({
          text: `${ORIGIN}\n0\nXcnaeacGWamtVZy3Ad7ZoqudgjqtL0lgz+Nw7/RgQyg=\n`,
          signers: [logSigner()],
        });
        return submit(witness, `old 0\n\n${signed.ok ? signed.value : ""}`);
      },
      "an empty checkpoint must have the empty root",
    ],
  ])("refuses %s as unprocessable", async (_, attempt, error) => {
    await expectRefusal(await attempt(newWitness()), 422, error);
  });

  it("does not move its size after refusing a checkpoint", async () => {
    const witness = newWitness();
    await submit(witness, await addCheckpointBody(0, { size: 5 }));
    await submit(witness, await addCheckpointBody(5, { size: 10, label: "forked" }, proofLines(5, 10)));
    expect((await submit(witness, await addCheckpointBody(5, { size: 10 }))).status).toBe(200);
  });

  it("only serves add-checkpoint", async () => {
    await expectRefusal(await submit(newWitness(), "", "/other"), 404, "not found");
  });

  it("only accepts POST", async () => {
    await expectRefusal(await submit(newWitness(), "", "/add-checkpoint", "GET"), 405, "add-checkpoint requires POST");
  });
});

describe("handling races and misconfiguration", () => {
  it("reports the store's size when another submission advanced it first", async () => {
    const lostRace: WitnessStore = {
      latest: async () => undefined,
      advance: async () => false,
    };
    const witness = createWitness({
      cosigners: [witnessCosigner()],
      logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }],
      store: lostRace,
    });
    const response = await submit(witness, await addCheckpointBody(0, { size: 5 }));
    expect(response.status).toBe(409);
    expect(await response.text()).toBe("0\n");
  });

  it("reports the winning size when another submission advanced the store first", async () => {
    let calls = 0;
    const raced: WitnessStore = {
      latest: async () => {
        calls += 1;
        return calls === 1 ? undefined : { size: 7n, rootHash: new Uint8Array(32) };
      },
      advance: async () => false,
    };
    const witness = createWitness({
      cosigners: [witnessCosigner()],
      logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }],
      store: raced,
    });
    expect(await (await submit(witness, await addCheckpointBody(0, { size: 5 }))).text()).toBe("7\n");
  });

  it("fails with a server error when it cannot cosign, reporting the cause without leaking it", async () => {
    const misnamed: NoteSigner = { ...witnessCosigner(), name: "Witness One" };
    const reported: unknown[] = [];
    const witness = createWitness({
      cosigners: [misnamed],
      logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }],
      store: createMemoryWitnessStore(),
      onError: (error) => reported.push(error),
    });
    await expectRefusal(await submit(witness, await addCheckpointBody(0, { size: 5 })), 500, "internal error");
    expect(reported).toEqual([new Error("cannot cosign: invalid signer name Witness One")]);
  });
});

describe("storing witnessed checkpoints", () => {
  it("refuses to advance from a size it is not at", async () => {
    const store = createMemoryWitnessStore();
    expect(await store.advance(ORIGIN, 3n, { size: 5n, rootHash: new Uint8Array(32) })).toBe(false);
    expect(await store.latest(ORIGIN)).toBeUndefined();
  });
});

describe("refusing oversized requests", () => {
  it("refuses a body larger than its limit with 413, without reading it all", async () => {
    const witness = createWitness({
      cosigners: [witnessCosigner()],
      logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }],
      store: createMemoryWitnessStore(),
      maxRequestBytes: 64,
    });
    await expectRefusal(await submit(witness, await addCheckpointBody(0, { size: 1 })), 413, "request body is larger than 64 bytes");
  });

  it("refuses a body larger than a mebibyte by default", async () => {
    await expectRefusal(await submit(newWitness(), "x".repeat(1024 * 1024 + 1)), 413, "request body is larger than 1048576 bytes");
  });
});

describe("answering when the witness itself fails", () => {
  const failingWitness = (reported: unknown[]): Witness =>
    createWitness({
      cosigners: [witnessCosigner()],
      logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }],
      store: {
        ...createMemoryWitnessStore(),
        latest: async () => {
          throw new Error("cannot read /var/lib/witness/state");
        },
      },
      onError: (error) => reported.push(error),
    });

  it("answers 500 with a fixed message, and reports the error", async () => {
    const reported: unknown[] = [];
    const response = await submit(failingWitness(reported), await addCheckpointBody(0, { size: 1 }));
    await expectRefusal(response, 500, "internal error\n");
    expect(reported).toEqual([new Error("cannot read /var/lib/witness/state")]);
  });

  it("reports the error on the console when no onError is given", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const witness = createWitness({
        cosigners: [witnessCosigner()],
        logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }],
        store: {
          ...createMemoryWitnessStore(),
          latest: async () => {
            throw new Error("store offline");
          },
        },
      });
      expect((await submit(witness, await addCheckpointBody(0, { size: 1 }))).status).toBe(500);
      expect(consoleError).toHaveBeenCalledWith(new Error("store offline"));
    } finally {
      consoleError.mockRestore();
    }
  });

  it("answers 500 through serveNode and keeps serving", async () => {
    const server = await serveNode({ handler: failingWitness([]).handle, port: 0, host: "127.0.0.1", onError: () => undefined });
    try {
      const body = await addCheckpointBody(0, { size: 1 });
      const statuses = [
        (await fetch(new URL("add-checkpoint", server.url), { method: "POST", body })).status,
        (await fetch(new URL("add-checkpoint", server.url), { method: "POST", body })).status,
      ];
      expect(statuses).toEqual([500, 500]);
    } finally {
      await server.close();
    }
  });
});
