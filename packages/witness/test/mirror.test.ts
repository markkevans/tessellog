import { encodeBundle, formatCheckpoint, integrate, leafHash, openNote, parseCheckpoint, signNote, tilePath, type NoteSigner } from "@tessellog/core";
import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { createMemoryMirrorStore, createMirror, type MirrorStore } from "../src/experimental.js";
import { addCheckpointBody, logSigner, logVerifier, ORIGIN, otherSigner, signedCheckpoint } from "./fixtures/log.js";
import {
  addEntries,
  addEntriesBody,
  addEntriesHeader,
  addPending,
  encodePackage,
  entry,
  MIRROR_URL,
  mirrorCosigner,
  mirrorWith,
  mirrorVerifier,
  newMirror,
  ORIGIN_HASH,
  packagesFor,
  read,
} from "./fixtures/mirror.js";

const bytesOf = async (response: Response): Promise<Uint8Array> => new Uint8Array(await response.arrayBuffer());

const expectResponse = async (response: Response, status: number, body: string, contentType = "text/plain; charset=utf-8") => {
  expect({ status: response.status, contentType: response.headers.get("content-type"), body: await response.text() }).toEqual({
    status,
    contentType,
    body,
  });
};

const infoOf = async (response: Response) => {
  const [pending, next, ticket = "", ...rest] = (await response.text()).split("\n");
  return {
    status: response.status,
    contentType: response.headers.get("content-type"),
    acceptEncoding: response.headers.get("accept-encoding"),
    lines: `${pending}\n${next}\n`,
    ticket: Buffer.from(ticket, "base64"),
    canonical: Buffer.from(ticket, "base64").toString("base64") === ticket && rest.join("\n") === "",
  };
};

const expectInfo = async (response: Response, status: number, pending: number, next: number) => {
  const info = await infoOf(response);
  expect({ ...info, ticket: info.ticket.length > 0 }).toEqual({
    status,
    contentType: "text/x.tlog.mirror-info",
    acceptEncoding: "gzip",
    lines: `${pending}\n${next}\n`,
    ticket: true,
    canonical: true,
  });
  return info.ticket;
};

const mirrored = async (size: number, mirror = newMirror()) => {
  await addPending(mirror, 0, size);
  expect((await addEntries(mirror, addEntriesBody({ start: 0, end: size }))).status).toBe(200);
  return mirror;
};

const servedCheckpoint = async (mirror: ReturnType<typeof newMirror>) => {
  const opened = await openNote({ message: await bytesOf(await read(mirror, "checkpoint")), verifiers: [logVerifier(), mirrorVerifier()] });
  return opened.ok ? { signers: opened.value.verifiedSignatures.map(({ name }) => name), ...parseCheckpoint(opened.value.text) } : opened;
};

const checkpointText = async (size: number): Promise<string> => (await signedCheckpoint({ size })).split("\n\n")[0] ?? "";

const failingCosigner = (): NoteSigner => ({ ...mirrorCosigner(), sign: async () => Promise.reject(new Error("the key is offline")) });

describe("mirroring a log (tlog-mirror add-entries)", () => {
  it("cosigns a checkpoint once it holds every entry, and serves the checkpoint with both signatures", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 300);
    const response = await addEntries(mirror, addEntriesBody({ start: 0, end: 300 }));
    expect(response.status).toBe(200);
    const opened = await openNote({
      message: new TextEncoder().encode(`${await checkpointText(300)}\n\n${await response.text()}`),
      verifiers: [mirrorVerifier()],
    });
    expect(opened.ok).toBe(true);
    expect(await servedCheckpoint(mirror)).toMatchObject({ signers: ["PeterNeumann", "mirror.example/m1"], ok: true, value: { size: 300n } });
  });

  it("mirrors a log that grows, entry package by entry package", async () => {
    const mirror = await mirrored(300);
    await addPending(mirror, 300, 1_000);
    expect((await addEntries(mirror, addEntriesBody({ start: 300, end: 1_000 }))).status).toBe(200);
    expect(await servedCheckpoint(mirror)).toMatchObject({ ok: true, value: { size: 1_000n } });
  });

  it("takes an upload that starts mid-bundle, completing the bundle from what it holds", async () => {
    const mirror = await mirrored(100);
    await addPending(mirror, 100, 300);
    expect((await addEntries(mirror, addEntriesBody({ start: 100, end: 300 }))).status).toBe(200);
    expect(await bytesOf(await read(mirror, "tile/entries/000"))).toEqual(encodeBundle(Array.from({ length: 256 }, (_, i) => entry(i))));
  });

  it("cosigns a checkpoint whose entries it already holds", async () => {
    const mirror = await mirrored(300);
    expect((await addEntries(mirror, addEntriesBody({ start: 300, end: 300 }))).status).toBe(200);
  });

  it("cosigns an empty log", async () => {
    const mirror = await mirrored(0);
    expect(await servedCheckpoint(mirror)).toMatchObject({ ok: true, value: { size: 0n } });
  });

  it("accepts a prefix of the packages with 202 and the next entry, and finishes when the rest arrive", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 600);
    const [first, second, third] = packagesFor(0, 600).map((bounds) => encodePackage(bounds, 600));
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 0, end: 600, packages: [first ?? new Uint8Array()] })), 202, 600, 256);
    await expectInfo(
      await addEntries(mirror, addEntriesBody({ start: 0, end: 600, packages: [first ?? new Uint8Array(), (second ?? new Uint8Array()).slice(0, 10)] })),
      202,
      600,
      256,
    );
    expect((await addEntries(mirror, addEntriesBody({ start: 256, end: 600, packages: [second ?? new Uint8Array(), third ?? new Uint8Array()] }))).status).toBe(200);
  });

  it("re-cosigns its mirror checkpoint when asked for it while ahead of it", async () => {
    const mirror = await mirrored(300);
    await addPending(mirror, 300, 600);
    const [first] = packagesFor(300, 600).map((bounds) => encodePackage(bounds, 600));
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 300, end: 600, packages: [first ?? new Uint8Array()] })), 202, 600, 512);
    expect((await addEntries(mirror, addEntriesBody({ start: 300, end: 300 }))).status).toBe(200);
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 600, end: 600 })), 409, 600, 512);
  });

  it("points a client whose upload stopped short at the pending checkpoint once the next entry is past its upload end", async () => {
    const mirror = await mirrored(600);
    await addPending(mirror, 600, 1_000);
    const [ahead] = packagesFor(600, 1_000).map((bounds) => encodePackage(bounds, 1_000));
    await addEntries(mirror, addEntriesBody({ start: 600, end: 1_000, packages: [ahead ?? new Uint8Array()] }));
    const [first] = packagesFor(0, 600).map((bounds) => encodePackage(bounds, 600));
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 0, end: 600, packages: [first ?? new Uint8Array()] })), 202, 1_000, 768);
  });

  it("points a client at the pending checkpoint when its upload end is already behind the next entry", async () => {
    const mirror = await mirrored(2_100);
    await addPending(mirror, 2_100, 3_000);
    const [first] = packagesFor(2_100, 3_000).map((bounds) => encodePackage(bounds, 3_000));
    await addEntries(mirror, addEntriesBody({ start: 2_100, end: 3_000, packages: [first ?? new Uint8Array()] }));
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 0, end: 2_100, packages: [] })), 409, 3_000, 2_304);
  });
});

describe("resuming uploads with tickets (tlog-mirror add-entries)", () => {
  const stoppedAt256Of300 = async (mirror = newMirror()) => {
    await addPending(mirror, 0, 300);
    const [first] = packagesFor(0, 300).map((bounds) => encodePackage(bounds, 300));
    const ticket = await expectInfo(await addEntries(mirror, addEntriesBody({ start: 0, end: 300, packages: [first ?? new Uint8Array()] })), 202, 300, 256);
    await addPending(mirror, 300, 600);
    return { mirror, ticket };
  };

  it("finishes an upload to a pending checkpoint that has since moved on, given the ticket", async () => {
    const { mirror, ticket } = await stoppedAt256Of300();
    expect((await addEntries(mirror, addEntriesBody({ start: 256, end: 300, ticket }))).status).toBe(200);
    expect(await servedCheckpoint(mirror)).toMatchObject({ ok: true, value: { size: 300n } });
  });

  it("refuses the same upload without the ticket, pointing at the new pending checkpoint", async () => {
    const { mirror } = await stoppedAt256Of300();
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 256, end: 300 })), 409, 600, 256);
  });

  it("ignores a ticket that has been tampered with", async () => {
    const { mirror, ticket } = await stoppedAt256Of300();
    const tampered = Uint8Array.from(ticket, (byte, i) => (i === ticket.length - 1 ? byte ^ 1 : byte));
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 256, end: 300, ticket: tampered })), 409, 600, 256);
  });

  it("ignores a ticket too short to hold a tag", async () => {
    const { mirror } = await stoppedAt256Of300();
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 256, end: 300, ticket: Uint8Array.of(1, 2, 3) })), 409, 600, 256);
  });

  it("ignores a ticket another mirror issued", async () => {
    const { ticket } = await stoppedAt256Of300();
    const { mirror } = await stoppedAt256Of300();
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 256, end: 300, ticket })), 409, 600, 256);
  });

  it("ignores a ticket issued for another log, even one signed with the same key", async () => {
    const mirror = mirrorWith({ logs: [ORIGIN, "example.com/other"] });
    const { ticket } = await stoppedAt256Of300(mirror);
    await addPending(mirror, 0, 600, "example.com/other");
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 0, end: 300, ticket, origin: "example.com/other" })), 409, 600, 0);
  });

  it("refuses a ticket for a checkpoint behind its mirror checkpoint, without signing anything", async () => {
    const signatures = { count: 0 };
    const counting: NoteSigner = {
      ...mirrorCosigner(),
      sign: async (message) => {
        signatures.count += 1;
        return mirrorCosigner().sign(message);
      },
    };
    const mirror = createMirror({ cosigners: [counting], logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }], store: createMemoryMirrorStore() });
    const { ticket } = await stoppedAt256Of300(mirror);
    expect((await addEntries(mirror, addEntriesBody({ start: 256, end: 600 }))).status).toBe(200);
    const signed = signatures.count;
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 300, end: 300, ticket })), 409, 600, 600);
    expect(signatures.count).toBe(signed);
  });

  it("refuses a ticket for a checkpoint of another size than the upload end", async () => {
    const { mirror, ticket } = await stoppedAt256Of300();
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 256, end: 299, ticket })), 409, 600, 256);
  });

  it("cosigns an older checkpoint whose cut bundle it holds only inside a wider one", async () => {
    const { mirror, ticket } = await stoppedAt256Of300();
    const [ahead] = packagesFor(256, 600).map((bounds) => encodePackage(bounds, 600));
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 256, end: 600, packages: [ahead ?? new Uint8Array()] })), 202, 600, 512);
    expect((await addEntries(mirror, addEntriesBody({ start: 300, end: 300, ticket }))).status).toBe(200);
    expect(await bytesOf(await read(mirror, "tile/entries/001.p/44"))).toEqual(encodeBundle(Array.from({ length: 44 }, (_, i) => entry(256 + i))));
    expect(await servedCheckpoint(mirror)).toMatchObject({ ok: true, value: { size: 300n } });
  });
});

describe("compressed and concurrent uploads (tlog-mirror add-entries)", () => {
  it("takes a gzip-compressed upload", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 300);
    const response = await mirror.handle(
      new Request(`${MIRROR_URL}/add-entries`, {
        method: "POST",
        body: Uint8Array.from(gzipSync(addEntriesBody({ start: 0, end: 300 }))),
        headers: { "content-type": "application/octet-stream", "content-encoding": "gzip" },
      }),
    );
    expect([response.status, response.headers.get("accept-encoding")]).toEqual([200, "gzip"]);
  });

  it("reads a short upload against a huge pending checkpoint without first listing every package", async () => {
    const mirror = newMirror();
    const size = 2n ** 40n;
    const signed = await signNote({
      text: formatCheckpoint({ origin: ORIGIN, size, rootHash: new Uint8Array(32).fill(7), extensions: [] }),
      signers: [logSigner()],
    });
    expect((await mirror.handle(new Request(`${MIRROR_URL}/add-checkpoint`, { method: "POST", body: `old 0\n\n${signed.ok ? signed.value : ""}` }))).status).toBe(200);
    const header = addEntriesHeader({ start: 0, end: Number(size) });
    await expectResponse(await addEntries(mirror, header), 400, "missing or truncated request body");
  });

  it("treats a gzip stream that breaks off as the end of the body", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 300);
    const compressed = gzipSync(addEntriesBody({ start: 0, end: 300 }));
    const corrupt = Uint8Array.from(compressed.subarray(0, compressed.length / 2));
    const response = await mirror.handle(
      new Request(`${MIRROR_URL}/add-entries`, {
        method: "POST",
        body: corrupt,
        headers: { "content-type": "application/octet-stream", "content-encoding": "gzip" },
      }),
    );
    await expectResponse(response, 400, "missing or truncated request body");
  });

  it("refuses a gzip request with no body as a bad request", async () => {
    const response = await newMirror().handle(
      new Request(`${MIRROR_URL}/add-entries`, {
        method: "POST",
        headers: { "content-type": "application/octet-stream", "content-encoding": "gzip" },
      }),
    );
    await expectResponse(response, 400, "malformed add-entries request");
  });

  it("takes an upload declared as identity-encoded", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 5);
    const response = await mirror.handle(
      new Request(`${MIRROR_URL}/add-entries`, {
        method: "POST",
        body: Uint8Array.from(addEntriesBody({ start: 0, end: 5 })),
        headers: { "content-type": "application/octet-stream", "content-encoding": "identity" },
      }),
    );
    expect(response.status).toBe(200);
  });

  it("refuses a content encoding it doesn't support", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 5);
    const response = await mirror.handle(
      new Request(`${MIRROR_URL}/add-entries`, {
        method: "POST",
        body: Uint8Array.from(addEntriesBody({ start: 0, end: 5 })),
        headers: { "content-type": "application/octet-stream", "content-encoding": "br" },
      }),
    );
    await expectResponse(response, 415, "add-entries accepts gzip or no content encoding");
  });

  it("cosigns for two clients uploading the same entries at once", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 600);
    const responses = await Promise.all([0, 1].map(() => addEntries(mirror, addEntriesBody({ start: 0, end: 600 }))));
    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
  });
});

describe("refusing uploads (tlog-mirror add-entries)", () => {
  it("refuses a body that is not application/octet-stream", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 5);
    await expectResponse(await addEntries(mirror, addEntriesBody({ start: 0, end: 5 }), "text/plain"), 415, "add-entries requires application/octet-stream");
  });

  it.each([
    ["an empty origin", Uint8Array.of(0)],
    ["a truncated origin", Uint8Array.of(5, 0x50)],
    ["an origin that is not UTF-8", Uint8Array.of(1, 0xff, ...new Uint8Array(18))],
    ["a truncated upload start", addEntriesHeader({ start: 0, end: 5 }).slice(0, 1 + ORIGIN.length + 4)],
    ["a truncated upload end", addEntriesHeader({ start: 0, end: 5 }).slice(0, 1 + ORIGIN.length + 12)],
    ["a truncated ticket length", addEntriesHeader({ start: 0, end: 5 }).slice(0, 1 + ORIGIN.length + 17)],
    ["a truncated ticket", addEntriesHeader({ start: 0, end: 5, ticket: Uint8Array.of(1, 2, 3) }).slice(0, -1)],
    ["no origin length", new Uint8Array()],
  ])("refuses %s as a bad request", async (_, body) => {
    const mirror = newMirror();
    await addPending(mirror, 0, 5);
    await expectResponse(await addEntries(mirror, body), 400, "malformed add-entries request");
  });

  it("refuses a request with no body as a bad request", async () => {
    const response = await newMirror().handle(
      new Request(`${MIRROR_URL}/add-entries`, { method: "POST", headers: { "content-type": "application/octet-stream" } }),
    );
    await expectResponse(response, 400, "malformed add-entries request");
  });

  it("refuses an upload that ends before it starts", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 5);
    await expectResponse(await addEntries(mirror, addEntriesBody({ start: 5, end: 4, packages: [] })), 400, "upload end is before upload start");
  });

  it("refuses a log it does not mirror", async () => {
    await expectResponse(await addEntries(newMirror(), addEntriesBody({ start: 0, end: 5, origin: "example.com/other" })), 404, "unknown log example.com/other");
  });

  it("refuses entries for a log that has never sent a checkpoint", async () => {
    await expectResponse(await addEntries(newMirror(), addEntriesBody({ start: 0, end: 5 })), 422, `no pending checkpoint for ${ORIGIN}`);
  });

  it("refuses an upload end that is neither its pending nor its mirror checkpoint, with where to resume", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 300);
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 0, end: 200 })), 409, 300, 0);
  });

  it("refuses an upload end behind its mirror checkpoint", async () => {
    const mirror = await mirrored(300);
    await addPending(mirror, 300, 600);
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 0, end: 100, packages: [] })), 409, 600, 300);
  });

  it("refuses an upload that starts beyond its next entry", async () => {
    const mirror = await mirrored(100);
    await addPending(mirror, 100, 600);
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 101, end: 600, packages: [] })), 409, 600, 100);
  });

  it("refuses an upload that resends more than 2,048 entries it already holds", async () => {
    const mirror = await mirrored(2_049);
    await addPending(mirror, 2_049, 3_000);
    await expectInfo(await addEntries(mirror, addEntriesBody({ start: 0, end: 2_049, packages: [] })), 409, 2_049, 2_049);
    expect((await addEntries(mirror, addEntriesBody({ start: 1, end: 3_000 }))).status).toBe(200);
  });

  it.each([
    ["inside an entry", (body: Uint8Array) => body.slice(0, 5)],
    ["inside an entry's length", (body: Uint8Array) => body.slice(0, 1)],
    ["before the proof's length", (body: Uint8Array) => body.slice(0, body.length - 1 - 3 * 32)],
    ["inside the proof", (body: Uint8Array) => body.slice(0, -1)],
  ])("refuses a first package truncated %s as a bad request", async (_, truncate) => {
    const mirror = newMirror();
    await addPending(mirror, 0, 5);
    const [only] = packagesFor(0, 5).map((bounds) => encodePackage(bounds, 5));
    await expectResponse(
      await addEntries(mirror, addEntriesBody({ start: 0, end: 5, packages: [truncate(only ?? new Uint8Array())] })),
      400,
      "missing or truncated request body",
    );
  });

  it("refuses a package with more than 63 proof hashes", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 5);
    const proof = Array.from({ length: 64 }, () => new Uint8Array(32));
    await expectResponse(
      await addEntries(mirror, addEntriesBody({ start: 0, end: 5, packages: [encodePackage({ tileStart: 0, start: 0, end: 5 }, 5, proof)] })),
      400,
      "an entry package carries at most 63 proof hashes",
    );
  });

  it("refuses entries that differ from the log's, and keeps none of them", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 5);
    const entries = [entry(0), entry(1), new TextEncoder().encode("forged"), entry(3), entry(4)];
    await expectResponse(
      await addEntries(mirror, addEntriesBody({ start: 0, end: 5, packages: [encodePackage({ tileStart: 0, start: 0, end: 5 }, 5, undefined, entries)] })),
      422,
      "calculated root does not match expected root",
    );
    expect((await read(mirror, "tile/entries/000.p/5")).status).toBe(404);
  });

  it("refuses a later package that fails its proof, keeping the packages before it", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 300);
    const [first] = packagesFor(0, 300).map((bounds) => encodePackage(bounds, 300));
    const bad = encodePackage({ tileStart: 256, start: 256, end: 300 }, 300, [new Uint8Array(32)]);
    await expectResponse(await addEntries(mirror, addEntriesBody({ start: 0, end: 300, packages: [first ?? new Uint8Array(), bad] })), 422, "calculated root does not match expected root");
    expect((await read(mirror, "tile/entries/000")).status).toBe(200);
  });
});

const checkpointReads = () => {
  const memory = createMemoryMirrorStore();
  let reads = 0;
  let held: { readonly at: number; readonly gate: Promise<void> } | undefined;
  const store: MirrorStore = {
    ...memory,
    readCheckpoint: async (origin) => {
      reads += 1;
      if (held?.at === reads) {
        await held.gate;
      }
      return memory.readCheckpoint(origin);
    },
  };
  const holdRead = (ahead: number): { readonly reached: () => boolean; readonly release: () => void } => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const at = reads + ahead;
    held = { at, gate };
    return { reached: () => reads >= at, release: () => release() };
  };
  return { store, holdRead };
};

describe("keeping the mirror consistent (tlog-mirror)", () => {
  it("never moves its checkpoint back when a smaller upload finishes after a larger one", async () => {
    const { store, holdRead } = checkpointReads();
    const mirror = newMirror(store);
    await addPending(mirror, 0, 300);
    const { reached, release } = holdRead(2);
    const smaller = addEntries(mirror, addEntriesBody({ start: 0, end: 300 }));
    await vi.waitFor(() => {
      expect(reached()).toBe(true);
    });
    await addPending(mirror, 300, 600);
    expect((await addEntries(mirror, addEntriesBody({ start: 300, end: 600 }))).status).toBe(200);
    release();
    await expectInfo(await smaller, 409, 600, 600);
    expect(await servedCheckpoint(mirror)).toMatchObject({ ok: true, value: { size: 600n } });
  });

  it("points a client that lost a commit race at the pending checkpoint when it is the newest", async () => {
    const { store, holdRead } = checkpointReads();
    const mirror = newMirror(store);
    await addPending(mirror, 0, 300);
    const [first] = packagesFor(0, 300).map((bounds) => encodePackage(bounds, 300));
    const ticket = await expectInfo(await addEntries(mirror, addEntriesBody({ start: 0, end: 300, packages: [first ?? new Uint8Array()] })), 202, 300, 256);
    await addPending(mirror, 300, 900);
    const { reached, release } = holdRead(2);
    const older = addEntries(mirror, addEntriesBody({ start: 256, end: 300, ticket }));
    await vi.waitFor(() => {
      expect(reached()).toBe(true);
    });
    expect((await addEntries(mirror, addEntriesBody({ start: 256, end: 900 }))).status).toBe(200);
    release();
    await expectInfo(await older, 409, 900, 900);
  });

  it("retries its checkpoint write when another writer lands first with the same size", async () => {
    const store = createMemoryMirrorStore();
    const rival = new TextEncoder().encode(await signedCheckpoint({ size: 300 }));
    const raced = { done: false };
    const racing: MirrorStore = {
      ...store,
      replaceCheckpoint: async (origin, checkpoint, replaces) => {
        if (!raced.done) {
          raced.done = true;
          await store.replaceCheckpoint(origin, rival, replaces);
        }
        return store.replaceCheckpoint(origin, checkpoint, replaces);
      },
    };
    const mirror = newMirror(racing);
    await addPending(mirror, 0, 300);
    expect((await addEntries(mirror, addEntriesBody({ start: 0, end: 300 }))).status).toBe(200);
    expect(await servedCheckpoint(mirror)).toMatchObject({ signers: ["PeterNeumann", "mirror.example/m1"] });
  });

  it("refuses to sign when its tiles don't reproduce the checkpoint, and reports it", async () => {
    const store = createMemoryMirrorStore();
    const onError = vi.fn();
    const corrupting: MirrorStore = { ...store, writeTile: (origin, address, hashes) => store.writeTile(origin, address, hashes.map((byte) => byte ^ 1)) };
    const mirror = createMirror({ cosigners: [mirrorCosigner()], logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }], store: corrupting, onError });
    await addPending(mirror, 0, 300);
    await expectResponse(await addEntries(mirror, addEntriesBody({ start: 0, end: 300 })), 500, "internal error\n");
    expect(onError).toHaveBeenCalledWith(new Error(`the mirror's tiles of ${ORIGIN} do not reproduce the root of checkpoint 300`));
    expect((await read(mirror, "checkpoint")).status).toBe(404);
  });

  it("reports a missing tile rather than treating it as empty", async () => {
    const store = createMemoryMirrorStore();
    const onError = vi.fn();
    const forgetful: MirrorStore = { ...store, writeTile: async () => undefined };
    const mirror = createMirror({ cosigners: [mirrorCosigner()], logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }], store: forgetful, onError });
    await addPending(mirror, 0, 300);
    await expectResponse(await addEntries(mirror, addEntriesBody({ start: 0, end: 300 })), 500, "internal error\n");
    expect(onError).toHaveBeenCalledWith(new Error(`the mirror of ${ORIGIN} is missing tile {"level":1,"index":"0","width":1}`));
  });

  it("reports a missing entry bundle when completing a mid-bundle upload", async () => {
    const store = createMemoryMirrorStore();
    const onError = vi.fn();
    const broken = { now: false };
    const forgetful: MirrorStore = { ...store, readEntryBundle: async (origin, address) => (broken.now ? undefined : store.readEntryBundle(origin, address)) };
    const mirror = createMirror({ cosigners: [mirrorCosigner()], logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }], store: forgetful, onError });
    await mirrored(100, mirror);
    broken.now = true;
    await addPending(mirror, 100, 300);
    await expectResponse(await addEntries(mirror, addEntriesBody({ start: 100, end: 300 })), 500, "internal error\n");
    expect(onError).toHaveBeenCalledWith(new Error(`the mirror of ${ORIGIN} has no readable tile/entries/000.p/100`));
  });

  it("reports an entry bundle that does not decode", async () => {
    const store = createMemoryMirrorStore();
    const onError = vi.fn();
    const broken = { now: false };
    const garbled: MirrorStore = {
      ...store,
      readEntryBundle: async (origin, address) => (broken.now ? Uint8Array.of(0, 9) : store.readEntryBundle(origin, address)),
    };
    const mirror = createMirror({ cosigners: [mirrorCosigner()], logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }], store: garbled, onError });
    await mirrored(100, mirror);
    broken.now = true;
    await addPending(mirror, 100, 300);
    await expectResponse(await addEntries(mirror, addEntriesBody({ start: 100, end: 300 })), 500, "internal error\n");
    expect(onError).toHaveBeenCalledWith(new Error(`the mirror of ${ORIGIN} has no readable tile/entries/000.p/100`));
  });

  it("reports a stored checkpoint that doesn't verify", async () => {
    const store = createMemoryMirrorStore();
    const onError = vi.fn();
    await store.replacePending(ORIGIN, new TextEncoder().encode(await signedCheckpoint({ size: 5, signer: otherSigner() })), undefined);
    const mirror = createMirror({ cosigners: [mirrorCosigner()], logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }], store, onError });
    await expectResponse(await addEntries(mirror, addEntriesBody({ start: 0, end: 5 })), 500, "internal error\n");
    expect(onError).toHaveBeenCalledWith(new Error(`a stored checkpoint of ${ORIGIN} does not open: note has no verifiable signatures`));
  });

  it("reports a stored checkpoint that isn't a checkpoint", async () => {
    const store = createMemoryMirrorStore();
    const onError = vi.fn();
    const signed = await signNote({ text: "not a checkpoint\n", signers: [logSigner()] });
    await store.replacePending(ORIGIN, new TextEncoder().encode(signed.ok ? signed.value : ""), undefined);
    const mirror = createMirror({ cosigners: [mirrorCosigner()], logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }], store, onError });
    await expectResponse(await addEntries(mirror, addEntriesBody({ start: 0, end: 5 })), 500, "internal error\n");
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining(`a stored checkpoint of ${ORIGIN} does not parse`) }));
  });

  it("reports a cosigner whose key is offline, and publishes nothing", async () => {
    const onError = vi.fn();
    const mirror = createMirror({
      cosigners: [failingCosigner()],
      logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }],
      store: createMemoryMirrorStore(),
      onError,
    });
    await addPending(mirror, 0, 5);
    await expectResponse(await addEntries(mirror, addEntriesBody({ start: 0, end: 5 })), 500, "internal error\n");
    expect(onError).toHaveBeenCalledWith(new Error("the key is offline"));
    expect((await read(mirror, "checkpoint")).status).toBe(404);
  });

  it("reports a cosigner that can't sign a note, and publishes nothing", async () => {
    const onError = vi.fn();
    const mirror = createMirror({
      cosigners: [{ ...mirrorCosigner(), name: "mirror example" }],
      logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }],
      store: createMemoryMirrorStore(),
      onError,
    });
    await addPending(mirror, 0, 5);
    await expectResponse(await addEntries(mirror, addEntriesBody({ start: 0, end: 5 })), 500, "internal error\n");
    expect(onError).toHaveBeenCalledWith(new Error("cannot cosign: invalid signer name mirror example"));
    expect((await read(mirror, "checkpoint")).status).toBe(404);
  });

  it("logs errors to the console when given no error handler", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const mirror = createMirror({ cosigners: [failingCosigner()], logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }], store: createMemoryMirrorStore() });
    await addPending(mirror, 0, 5);
    expect((await addEntries(mirror, addEntriesBody({ start: 0, end: 5 }))).status).toBe(500);
    expect(consoleError).toHaveBeenCalledOnce();
    consoleError.mockRestore();
  });
});

describe("updating the pending checkpoint (tlog-mirror add-checkpoint)", () => {
  it("accepts a checkpoint without cosigning it", async () => {
    await expectResponse(await addPending(newMirror(), 0, 5), 200, "");
  });

  it("serves no checkpoint until it holds the entries", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 5);
    expect((await read(mirror, "checkpoint")).status).toBe(404);
  });

  it("keeps the log's signature and leaves out signatures it can't verify", async () => {
    const mirror = newMirror();
    const body = await addCheckpointBody(0, { size: 5 });
    const witnessed = await signNote({ text: `${await checkpointText(5)}\n`, signers: [otherSigner()] });
    const extra = witnessed.ok ? witnessed.value.slice(witnessed.value.indexOf("\n\n") + 2) : "";
    await mirror.handle(new Request(`${MIRROR_URL}/add-checkpoint`, { method: "POST", body: `${body}${extra}` }));
    await addEntries(mirror, addEntriesBody({ start: 0, end: 5 }));
    const served = new TextDecoder().decode(await bytesOf(await read(mirror, "checkpoint")));
    expect(served.split("\n").filter((line) => line.startsWith("—")).map((line) => line.split(" ")[1])).toEqual(["PeterNeumann", "mirror.example/m1"]);
  });

  it("refuses an inconsistent checkpoint, as a witness does", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 5);
    const forked = await addCheckpointBody(5, { size: 10, label: "fork" }, []);
    expect((await mirror.handle(new Request(`${MIRROR_URL}/add-checkpoint`, { method: "POST", body: forked }))).status).toBe(422);
  });

  it("reports its pending size when the old size does not match", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 5);
    await expectResponse(await addPending(mirror, 3, 10), 409, "5\n", "text/x.tlog.size");
  });

  it("reports the winner's size when another update lands first", async () => {
    const store = createMemoryMirrorStore();
    const rival = new TextEncoder().encode(await signedCheckpoint({ size: 7 }));
    const racing: MirrorStore = {
      ...store,
      replacePending: async (origin, checkpoint, replaces) => {
        await store.replacePending(origin, rival, replaces);
        return store.replacePending(origin, checkpoint, replaces);
      },
    };
    await expectResponse(await addPending(newMirror(racing), 0, 5), 409, "7\n", "text/x.tlog.size");
  });

  it("refuses a request body over its limit", async () => {
    const mirror = createMirror({
      cosigners: [mirrorCosigner()],
      logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }],
      store: createMemoryMirrorStore(),
      maxRequestBytes: 10,
    });
    await expectResponse(await addPending(mirror, 0, 5), 413, "request body is larger than 10 bytes");
  });
});

describe("serving the mirrored log (tlog-tiles)", () => {
  it("serves the entry bundles it was sent", async () => {
    const mirror = await mirrored(300);
    expect(await bytesOf(await read(mirror, "tile/entries/000"))).toEqual(encodeBundle(Array.from({ length: 256 }, (_, i) => entry(i))));
    expect(await bytesOf(await read(mirror, "tile/entries/001.p/44"))).toEqual(encodeBundle(Array.from({ length: 44 }, (_, i) => entry(256 + i))));
  });

  it("serves the same hash tiles as the log", async () => {
    const mirror = await mirrored(600);
    const { tiles } = await integrate({
      fromSize: 0n,
      leafHashes: Array.from({ length: 600 }, (_, i) => leafHash(entry(i))),
      readTile: async () => Promise.reject(new Error("an empty tree has no tiles")),
    });
    const served = await Promise.all(tiles.map(async (tile) => [tilePath(tile), await bytesOf(await read(mirror, tilePath(tile)))]));
    expect(served).toEqual(tiles.map((tile) => [tilePath(tile), tile.hashes]));
  });

  it("serves its checkpoint as text, to anyone", async () => {
    const response = await read(await mirrored(5), "checkpoint");
    expect([response.headers.get("content-type"), response.headers.get("access-control-allow-origin")]).toEqual(["text/plain; charset=utf-8", "*"]);
  });

  it("answers HEAD with the length and no body", async () => {
    const mirror = await mirrored(5);
    const response = await mirror.handle(new Request(`${MIRROR_URL}/${ORIGIN_HASH}/tile/entries/000.p/5`, { method: "HEAD" }));
    expect([response.status, response.headers.get("content-length"), await response.text()]).toEqual([
      200,
      String(encodeBundle(Array.from({ length: 5 }, (_, i) => entry(i))).length),
      "",
    ]);
  });

  it.each([
    `${"0".repeat(64)}/checkpoint`,
    `${ORIGIN_HASH}/tile/0/x000/000`,
    `${ORIGIN_HASH}/tile/entries/002`,
    `${ORIGIN_HASH}/.state/lock`,
    "checkpoint",
    "submit",
  ])("answers 404 for %s", async (path) => {
    await expectResponse(await (await mirrored(5)).handle(new Request(`${MIRROR_URL}/${path}`)), 404, "not found");
  });

  it.each([
    ["GET", "/add-entries", "add-entries requires POST"],
    ["GET", "/add-checkpoint", "add-checkpoint requires POST"],
    ["POST", `/${ORIGIN_HASH}/checkpoint`, "reads require GET"],
  ])("answers %s %s with 405", async (method, path, message) => {
    await expectResponse(await newMirror().handle(new Request(`${MIRROR_URL}${path}`, { method })), 405, message);
  });
});
