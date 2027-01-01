import { encodeBundle, openNote } from "@tessellog/core";
import { describe, expect, it, vi } from "vitest";
import { startMirroring, type Mirror } from "../src/experimental.js";
import { growingLog, type LogFiles } from "./fixtures/growing-log.js";
import { logVerifier, ORIGIN, required } from "./fixtures/log.js";
import { MIRROR_URL, mirrorVerifier, mirrorWith, newMirror, read } from "./fixtures/mirror.js";

const routeTo =
  (mirror: Mirror): typeof fetch =>
  async (input, init) =>
    mirror.handle(new Request(input, init));

const urlOf = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : input.toString());

const mirroredSize = async (mirror: Mirror): Promise<string | undefined> => {
  const reply = await read(mirror, "checkpoint");
  return reply.ok ? (await reply.text()).split("\n")[1] : undefined;
};

const mirrors = [{ url: MIRROR_URL, verifier: mirrorVerifier() }];

describe("pushing published checkpoints to mirrors", () => {
  it("pushes each published checkpoint and its entries, so the mirror serves the log with its cosignature", async () => {
    const mirror = newMirror();
    const log = growingLog();
    const mirroring = startMirroring({ mirrors, files: log.files, fetch: routeTo(mirror) });
    try {
      mirroring.published(await log.growTo(300));
      await vi.waitFor(async () => expect(await mirroredSize(mirror)).toBe("300"));
      mirroring.published(await log.growTo(600));
      await vi.waitFor(async () => expect(await mirroredSize(mirror)).toBe("600"));
      const served = await read(mirror, "checkpoint");
      const opened = required(await openNote({ message: new Uint8Array(await served.arrayBuffer()), verifiers: [logVerifier(), mirrorVerifier()] }));
      expect(opened.verifiedSignatures.map(({ name }) => name)).toEqual([ORIGIN, mirrorVerifier().name]);
    } finally {
      await mirroring.stop();
    }
  });

  it("reports a mirror that refuses the log through onError", async () => {
    const errors: unknown[] = [];
    const log = growingLog();
    const mirroring = startMirroring({ mirrors, files: log.files, fetch: routeTo(mirrorWith({ logs: ["example.com/other"] })), onError: (error) => errors.push(error) });
    try {
      mirroring.published(await log.growTo(1));
      await vi.waitFor(() =>
        expect(errors).toContainEqual(new Error(`mirror ${mirrorVerifier().name} refused the checkpoint with status 404: unknown log ${ORIGIN}`)),
      );
    } finally {
      await mirroring.stop();
    }
  });

  it("pushes only the newest checkpoint once a slow mirror is free", async () => {
    const mirror = newMirror();
    const log = growingLog();
    const checkpointSizes: string[] = [];
    const held: { release: () => void } = { release: () => undefined };
    const gate = new Promise<void>((resolve) => {
      held.release = resolve;
    });
    const slow: typeof fetch = async (input, init) => {
      if (urlOf(input).endsWith("/add-checkpoint")) {
        const lines = (typeof init?.body === "string" ? init.body : "").split("\n");
        checkpointSizes.push(lines[lines.indexOf(ORIGIN) + 1] ?? "");
        if (checkpointSizes.length === 1) {
          await gate;
        }
      }
      return routeTo(mirror)(input, init);
    };
    const mirroring = startMirroring({ mirrors, files: log.files, fetch: slow });
    try {
      mirroring.published(await log.growTo(1));
      await vi.waitFor(() => expect(checkpointSizes).toHaveLength(1));
      mirroring.published(await log.growTo(2));
      mirroring.published(await log.growTo(3));
      held.release();
      await vi.waitFor(async () => expect(await mirroredSize(mirror)).toBe("3"));
      expect(checkpointSizes).toEqual(["1", "3"]);
    } finally {
      await mirroring.stop();
    }
  });

  it("abandons a push in progress when it stops, without reporting it", async () => {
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
    const log = growingLog();
    const mirroring = startMirroring({ mirrors, files: log.files, fetch: hanging, onError: (error) => errors.push(error) });
    mirroring.published(await log.growTo(1));
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    await mirroring.stop();
    expect(signals.map(({ aborted }) => aborted)).toEqual([true]);
    expect(errors).toEqual([]);
  });

  it("pushes nothing once stopped", async () => {
    const requested: string[] = [];
    const log = growingLog();
    const mirroring = startMirroring({ mirrors, files: log.files, fetch: async (input) => {
      requested.push(urlOf(input));
      return new Response("", { status: 500 });
    } });
    await mirroring.stop();
    mirroring.published(await log.growTo(1));
    await new Promise((resolve) => setImmediate(resolve));
    expect(requested).toEqual([]);
  });
});

describe("failing to read the log for a mirror", () => {
  const withBundles = (files: LogFiles, bundle: (stored: Uint8Array | undefined) => Uint8Array | undefined): LogFiles => ({
    ...files,
    readEntryBundle: async (address) => bundle(await files.readEntryBundle(address)),
  });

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
    const log = growingLog();
    const mirroring = startMirroring({ mirrors, files: withBundles(log.files, bundle), fetch: routeTo(newMirror()), onError: (failure) => errors.push(failure) });
    try {
      mirroring.published(await log.growTo(1));
      await vi.waitFor(() => expect(errors).toContainEqual(new Error(error)));
    } finally {
      await mirroring.stop();
    }
  });

  it("reports a missing tile", async () => {
    const errors: unknown[] = [];
    const log = growingLog();
    const files: LogFiles = { ...log.files, readTile: async () => undefined };
    const mirroring = startMirroring({ mirrors, files, fetch: routeTo(newMirror()), onError: (failure) => errors.push(failure) });
    try {
      mirroring.published(await log.growTo(300));
      await vi.waitFor(() => expect(errors).toContainEqual(expect.objectContaining({ message: expect.stringMatching(/^missing tile tile\/0\//) })));
    } finally {
      await mirroring.stop();
    }
  });
});
