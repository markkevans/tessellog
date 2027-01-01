import { openNote } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { createMirrorClient, type Mirror } from "../src/experimental.js";
import { logVerifier } from "./fixtures/log.js";
import { MIRROR_URL, mirrorFetch, type EntryRead, mirrorSubmission, mirrorVerifier, newMirror, read, addPending, mirrorWith } from "./fixtures/mirror.js";

const urlOf = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : input.toString());

const firstChunks = (body: ReadableStream<unknown>, count: number): ReadableStream<unknown> => {
  const reader = body.getReader();
  let sent = 0;
  return new ReadableStream<unknown>({
    pull: async (controller) => {
      const { done, value } = await reader.read();
      if (done || sent === count) {
        controller.close();
        return;
      }
      controller.enqueue(value);
      sent += 1;
    },
  });
};

const interceptEntries =
  (mirror: Mirror, intercept: (attempt: number, body: ReadableStream<unknown>) => Promise<ReadableStream<unknown>>): typeof fetch =>
  async (input, init) => {
    if (!urlOf(input).endsWith("/add-entries") || !(init?.body instanceof ReadableStream)) {
      return mirrorFetch(mirror)(input, init);
    }
    attempts.set(mirror, (attempts.get(mirror) ?? 0) + 1);
    return mirrorFetch(mirror)(input, { ...init, body: await intercept(attempts.get(mirror) ?? 0, init.body) });
  };

const attempts = new WeakMap<Mirror, number>();

const clientWith = (fetchImpl: typeof fetch) => createMirrorClient({ url: MIRROR_URL, verifier: mirrorVerifier(), fetch: fetchImpl });

describe("pushing a log to a mirror", () => {
  it("uploads every entry of a new log and returns the mirror's verified cosignature", async () => {
    const mirror = newMirror();
    const client = clientWith(mirrorFetch(mirror));
    const submission = await mirrorSubmission(300);
    const result = await client.mirror(submission);
    const served = await (await read(mirror, "checkpoint")).text();
    const opened = await openNote({ message: new TextEncoder().encode(served), verifiers: [logVerifier(), mirrorVerifier()] });
    expect(result).toEqual({ ok: true, value: expect.stringMatching(/^— mirror\.example\/m1 [A-Za-z0-9+/]+=*\n$/) });
    expect(opened.ok && opened.value.verifiedSignatures.map(({ name }) => name)).toEqual(["PeterNeumann", "mirror.example/m1"]);
    expect(served).toBe(`${submission.checkpoint}${result.ok ? result.value : ""}`);
  });

  it("sends a later checkpoint with a consistency proof and uploads only the entries the mirror lacks", async () => {
    const mirror = newMirror();
    const client = clientWith(mirrorFetch(mirror));
    await client.mirror(await mirrorSubmission(300));
    const reads: EntryRead[] = [];
    const result = await client.mirror(await mirrorSubmission(600, reads));
    expect(result.ok).toBe(true);
    expect(reads).toEqual([
      { start: 300n, end: 512n },
      { start: 512n, end: 600n },
    ]);
    expect(await read(mirror, "checkpoint").then((reply) => reply.text())).toMatch(/^PeterNeumann\n600\n/);
  });

  it("sends the same checkpoint again without any entries, as a republished checkpoint", async () => {
    const mirror = newMirror();
    const client = clientWith(mirrorFetch(mirror));
    await client.mirror(await mirrorSubmission(300));
    const reads: EntryRead[] = [];
    expect((await client.mirror(await mirrorSubmission(300, reads))).ok).toBe(true);
    expect(reads).toEqual([]);
  });

  it("proves its checkpoint from the mirror's pending size when the mirror already has one", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 200);
    const client = clientWith(mirrorFetch(mirror));
    expect((await client.mirror(await mirrorSubmission(300))).ok).toBe(true);
  });

  it("resumes from the mirror's next entry when the mirror holds more than it will take again", async () => {
    const mirror = newMirror();
    await clientWith(mirrorFetch(mirror)).mirror(await mirrorSubmission(2100));
    const reads: EntryRead[] = [];
    const fresh = clientWith(mirrorFetch(mirror));
    expect((await fresh.mirror(await mirrorSubmission(2200, reads))).ok).toBe(true);
    expect(reads.at(-1)).toEqual({ start: 2100n, end: 2200n });
  });

  it("sends at most 32 entry packages in one request and continues after the mirror's 202", async () => {
    const mirror = newMirror();
    const statuses: number[] = [];
    const counting: typeof fetch = async (input, init) => {
      const reply = await mirrorFetch(mirror)(input, init);
      if (urlOf(input).endsWith("/add-entries")) {
        statuses.push(reply.status);
      }
      return reply;
    };
    const reads: EntryRead[] = [];
    const client = clientWith(counting);
    expect((await client.mirror(await mirrorSubmission(32 * 256 + 10, reads))).ok).toBe(true);
    expect(statuses).toEqual([202, 200]);
    expect(reads.slice(31)).toEqual([
      { start: 31n * 256n, end: 32n * 256n },
      { start: 32n * 256n, end: 32n * 256n + 10n },
    ]);
  }, 20_000);

  it("finishes an interrupted upload with the mirror's ticket after the pending checkpoint moves on", async () => {
    const mirror = newMirror();
    const fetch = interceptEntries(mirror, async (attempt, body) => {
      if (attempt === 1) {
        return firstChunks(body, 2);
      }
      await addPending(mirror, 300, 400);
      return body;
    });
    const client = clientWith(fetch);
    expect((await client.mirror(await mirrorSubmission(300))).ok).toBe(true);
    expect(attempts.get(mirror)).toBe(2);
    expect(await read(mirror, "checkpoint").then((reply) => reply.text())).toMatch(/^PeterNeumann\n300\n/);
  });

  it("gives up when the mirror keeps answering 409 without letting the upload progress", async () => {
    const mirror = newMirror();
    const fetch = interceptEntries(mirror, async (attempt, body) => {
      if (attempt === 1) {
        await addPending(mirror, 300, 400);
      }
      return body;
    });
    const client = clientWith(fetch);
    expect(await client.mirror(await mirrorSubmission(300))).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 kept answering 409 without taking entries (pending 400, next entry 0)",
    });
    expect(attempts.get(mirror)).toBe(3);
  });

  it("compresses its uploads with gzip once the mirror has said it accepts them", async () => {
    const mirror = newMirror();
    const encodings: (string | null)[] = [];
    const recording: typeof fetch = async (input, init) => {
      if (urlOf(input).endsWith("/add-entries")) {
        encodings.push(new Headers(init?.headers).get("content-encoding"));
      }
      return mirrorFetch(mirror)(input, init);
    };
    const client = clientWith(recording);
    await client.mirror(await mirrorSubmission(300));
    expect((await client.mirror(await mirrorSubmission(600))).ok).toBe(true);
    expect(encodings).toEqual([null, "gzip"]);
  });
});

const scripted = (replies: Readonly<Record<string, readonly (() => Response)[]>>, seen: { path: string; init: RequestInit | undefined }[] = []): typeof fetch => {
  const counts = new Map<string, number>();
  return async (input, init) => {
    const path = new URL(urlOf(input)).pathname.slice(1);
    const count = counts.get(path) ?? 0;
    counts.set(path, count + 1);
    seen.push({ path, init });
    const queue = replies[path] ?? [];
    const reply = queue[Math.min(count, queue.length - 1)];
    if (reply === undefined) {
      throw new Error(`unexpected request to ${path}`);
    }
    return reply();
  };
};

const info = (body: string, status = 409) => () => new Response(body, { status, headers: { "content-type": "text/x.tlog.mirror-info" } });
const accepted = () => new Response(null, { status: 200 });
describe("failing to push a log to a mirror", () => {
  it("reports a mirror that refuses the checkpoint, without uploading entries", async () => {
    const mirror = mirrorWith({ logs: ["example.com/other"] });
    const reads: EntryRead[] = [];
    expect(await clientWith(mirrorFetch(mirror)).mirror(await mirrorSubmission(300, reads))).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 refused the checkpoint with status 404: unknown log PeterNeumann",
    });
    expect(reads).toEqual([]);
  });

  it("reports a mirror whose pending checkpoint is already newer", async () => {
    const mirror = newMirror();
    await addPending(mirror, 0, 400);
    expect(await clientWith(mirrorFetch(mirror)).mirror(await mirrorSubmission(300))).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 has a newer pending checkpoint (400) than this one (300)",
    });
  });

  it("reports a conflict that carries no valid size", async () => {
    const fetch = scripted({ "add-checkpoint": [() => new Response("banana", { status: 409 })] });
    expect(await clientWith(fetch).mirror(await mirrorSubmission(300))).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 reported a conflict without a valid size: banana",
    });
  });

  it("reports a mirror that keeps reporting a different pending size", async () => {
    const fetch = scripted({ "add-checkpoint": [() => new Response("100\n", { status: 409 })] });
    expect(await clientWith(fetch).mirror(await mirrorSubmission(300))).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 kept reporting a different pending size",
    });
  });

  it("reports a mirror it cannot reach", async () => {
    const refusing: typeof fetch = async () => Promise.reject(new Error("connection refused"));
    expect(await clientWith(refusing).mirror(await mirrorSubmission(300))).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 is unreachable: connection refused",
    });
  });

  it("reports a mirror that becomes unreachable during the upload", async () => {
    const checkpointOnly = scripted({ "add-checkpoint": [accepted] });
    const failing: typeof fetch = async (input, init) =>
      urlOf(input).endsWith("/add-entries") ? Promise.reject(new Error("connection reset")) : checkpointOnly(input, init);
    expect(await clientWith(failing).mirror(await mirrorSubmission(300))).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 is unreachable: connection reset",
    });
  });

  it("reports entries the mirror refuses", async () => {
    const mirror = newMirror();
    const submission = { ...(await mirrorSubmission(300)), subtreeProof: async () => [] };
    expect(await clientWith(mirrorFetch(mirror)).mirror(submission)).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 refused the entries with status 422: subtree consistency proof has the wrong number of hashes",
    });
  });

  it("starts an upload of a huge log without first listing every package", async () => {
    const fetch = scripted({ "add-checkpoint": [accepted], "add-entries": [() => new Response("nope", { status: 422 })] });
    const huge = {
      ...(await mirrorSubmission(1)),
      size: 2n ** 40n,
      subtreeProof: async () => [],
      entries: async (start: bigint, end: bigint) => Array.from({ length: Number(end - start) }, () => new Uint8Array(1)),
    };
    expect(await clientWith(fetch).mirror(huge)).toEqual({ ok: false, error: "mirror mirror.example/m1 refused the entries with status 422: nope" });
  });

  it("reports a malformed reply to an upload", async () => {
    const fetch = scripted({ "add-checkpoint": [accepted], "add-entries": [info("banana")] });
    expect(await clientWith(fetch).mirror(await mirrorSubmission(300))).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 sent a malformed reply to add-entries: banana",
    });
  });

  it("reports a malformed ticket", async () => {
    const fetch = scripted({ "add-checkpoint": [accepted], "add-entries": [info("300\n0\n!!!\n")] });
    expect(await clientWith(fetch).mirror(await mirrorSubmission(300))).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 sent a malformed reply to add-entries: 300\n0\n!!!\n",
    });
  });

  it("stops at a mirror that reports a next entry beyond the checkpoint", async () => {
    const seen: { path: string; init: RequestInit | undefined }[] = [];
    const beyond = Array.from({ length: 20 }, (_, i) => info(`300\n${301 + i}\n\n`));
    const fetch = scripted({ "add-checkpoint": [accepted], "add-entries": [...beyond, () => new Response("gave up", { status: 422 })] }, seen);
    expect(await clientWith(fetch).mirror(await mirrorSubmission(300))).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 reported next entry 301, beyond the checkpoint's 300 entries",
    });
    expect(seen.filter(({ path }) => path === "add-entries")).toHaveLength(1);
  });

  it("carries on when the mirror reports a next entry equal to the checkpoint's size", async () => {
    const seen: { path: string; init: RequestInit | undefined }[] = [];
    const fetch = scripted({ "add-checkpoint": [accepted], "add-entries": [info("300\n300\n\n"), () => new Response("done", { status: 422 })] }, seen);
    expect(await clientWith(fetch).mirror(await mirrorSubmission(300))).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 refused the entries with status 422: done",
    });
    expect(seen.filter(({ path }) => path === "add-entries")).toHaveLength(2);
  });

  it("counts a next entry that moves back as no progress", async () => {
    const seen: { path: string; init: RequestInit | undefined }[] = [];
    const fetch = scripted({ "add-checkpoint": [accepted], "add-entries": [info("300\n0\n\n"), info("300\n5\n\n"), info("300\n0\n\n")] }, seen);
    expect(await clientWith(fetch).mirror(await mirrorSubmission(300))).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 kept answering 409 without taking entries (pending 300, next entry 0)",
    });
    expect(seen.filter(({ path }) => path === "add-entries")).toHaveLength(5);
  });

  it("reports a reply to an upload that is not a valid cosignature", async () => {
    const fetch = scripted({ "add-checkpoint": [accepted], "add-entries": [() => new Response("— mirror.example/m1 AAAA\n")] });
    expect(await clientWith(fetch).mirror(await mirrorSubmission(300))).toEqual({
      ok: false,
      error: "mirror mirror.example/m1 returned no valid cosignature",
    });
  });

  it("rejects with the log's own failure to read its entries", async () => {
    const mirror = newMirror();
    const submission = {
      ...(await mirrorSubmission(300)),
      entries: async () => Promise.reject(new Error("cannot read tile/entries/000")),
    };
    await expect(clientWith(mirrorFetch(mirror)).mirror(submission)).rejects.toEqual(new Error("cannot read tile/entries/000"));
  });

  it("passes the caller's signal to every request", async () => {
    const seen: { path: string; init: RequestInit | undefined }[] = [];
    const mirror = newMirror();
    const recording: typeof fetch = async (input, init) => {
      seen.push({ path: urlOf(input), init });
      return mirrorFetch(mirror)(input, init);
    };
    const signal = new AbortController().signal;
    await clientWith(recording).mirror(await mirrorSubmission(300), { signal });
    expect(seen.map(({ init }) => init?.signal)).toEqual([signal, signal]);
  });
});

