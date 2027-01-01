import { describe, expect, it } from "vitest";
import { createTlogProofMaker } from "../src/experimental.js";
import { createHttpFetcher, createLogClient, type LogClient } from "../src/index.js";
import { LOG_KEY_NAME, logVerifier } from "./fixtures/keys.js";
import { BASE_URL, fakeServer, entriesFor, servedLog } from "./fixtures/served-log.js";

const clientWith = (fetch: typeof globalThis.fetch): LogClient =>
  createLogClient({
    fetcher: createHttpFetcher({ baseUrl: BASE_URL, fetch }),
    origin: LOG_KEY_NAME,
    logVerifier: logVerifier(),
  });

const serverError = async (): Promise<typeof globalThis.fetch> => {
  const { files } = await servedLog(entriesFor(3));
  return fakeServer(files, BASE_URL, (path) => (path === "checkpoint" ? 500 : undefined)).fetch;
};

const unreachable: typeof globalThis.fetch = async () => {
  throw new TypeError("fetch failed");
};

describe("reporting a log the client cannot reach", () => {
  it("returns a failure, not an exception, when the server answers the checkpoint with an error", async () => {
    expect(await clientWith(await serverError()).latestCheckpoint()).toEqual({
      ok: false,
      error: `cannot read the checkpoint: GET ${BASE_URL}checkpoint failed with status 500`,
    });
  });

  it("returns a failure, not an exception, when the network fails", async () => {
    expect(await clientWith(unreachable).latestCheckpoint()).toEqual({
      ok: false,
      error: "cannot read the checkpoint: fetch failed",
    });
  });

  it("returns a failure when making a tlog proof from a log it cannot reach", async () => {
    const maker = createTlogProofMaker({ fetcher: createHttpFetcher({ baseUrl: BASE_URL, fetch: unreachable }), origin: LOG_KEY_NAME, logVerifier: logVerifier() });
    expect(await maker.make({ index: 0n })).toEqual({
      ok: false,
      error: "cannot read the checkpoint: fetch failed",
    });
  });
});

describe("a fetch that rejects with something other than an Error", () => {
  it("reports what it rejected with, rather than undefined", async () => {
    const notAnError: unknown = "connection reset";
    const client = createLogClient({
      fetcher: createHttpFetcher({ baseUrl: "https://log.example/", fetch: async () => Promise.reject(notAnError) }),
      logVerifier: logVerifier(),
    });
    expect(await client.latestCheckpoint()).toEqual({ ok: false, error: "cannot read the checkpoint: connection reset" });
  });
});
