import { once } from "node:events";
import { createServer } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHttpFetcher } from "../src/index.js";
import { BASE_URL, entriesFor, fakeServer, servedLog } from "./fixtures/served-log.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetching a log over HTTP", () => {
  it("reads the checkpoint, tiles and entry bundles", async () => {
    const { files } = await servedLog(entriesFor(300));
    const fetcher = createHttpFetcher({ baseUrl: BASE_URL, fetch: fakeServer(files).fetch });
    expect(await fetcher.readCheckpoint()).toEqual(files.get("checkpoint"));
    expect(await fetcher.readTile({ level: 0, index: 1n, width: 44 })).toEqual(
      files.get("tile/0/001.p/44"),
    );
    expect(await fetcher.readEntryBundle({ index: 0n, width: 256 })).toEqual(
      files.get("tile/entries/000"),
    );
  });

  it("reports resources the server does not have as missing", async () => {
    const fetcher = createHttpFetcher({ baseUrl: BASE_URL, fetch: fakeServer(new Map()).fetch });
    expect(await fetcher.readCheckpoint()).toBeUndefined();
  });

  it("fails with the status and URL when the server errors", async () => {
    const server = fakeServer(new Map(), BASE_URL, () => 503);
    const fetcher = createHttpFetcher({ baseUrl: BASE_URL, fetch: server.fetch });
    await expect(fetcher.readCheckpoint()).rejects.toThrow(
      `GET ${BASE_URL}checkpoint failed with status 503`,
    );
  });

  it("resolves paths under a base URL given without a trailing slash", async () => {
    const server = fakeServer(new Map());
    const fetcher = createHttpFetcher({ baseUrl: "https://log.example/prefix", fetch: server.fetch });
    await fetcher.readTile({ level: 2, index: 1_234_067n, width: 256 });
    expect(server.requested()).toEqual(["https://log.example/prefix/tile/2/x001/x234/067"]);
  });

  it("uses the global fetch when none is given", async () => {
    const { files } = await servedLog(entriesFor(1));
    vi.stubGlobal("fetch", fakeServer(files).fetch);
    const fetcher = createHttpFetcher({ baseUrl: BASE_URL });
    expect(await fetcher.readCheckpoint()).toEqual(files.get("checkpoint"));
  });
});

describe("fetching from a slow or hostile log", () => {
  const answering = (body: Uint8Array): typeof fetch => async () => new Response(Uint8Array.from(body));

  it("gives up on a request that takes longer than its timeout", async () => {
    const hanging: typeof fetch = (_, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
    const fetcher = createHttpFetcher({ baseUrl: BASE_URL, fetch: hanging, timeout: 20 });
    await expect(fetcher.readCheckpoint()).rejects.toThrow(`GET ${BASE_URL}checkpoint timed out after 20 ms`);
  });

  it("refuses a tile larger than any tile can be", async () => {
    const fetcher = createHttpFetcher({ baseUrl: BASE_URL, fetch: answering(new Uint8Array(8 * 1024 + 1)) });
    await expect(fetcher.readTile({ level: 0, index: 0n, width: 256 })).rejects.toThrow(
      `GET ${BASE_URL}tile/0/000 returned more than 8192 bytes`,
    );
  });

  it("refuses a checkpoint larger than a mebibyte", async () => {
    const fetcher = createHttpFetcher({ baseUrl: BASE_URL, fetch: answering(new Uint8Array(1024 * 1024 + 1)) });
    await expect(fetcher.readCheckpoint()).rejects.toThrow(`GET ${BASE_URL}checkpoint returned more than 1048576 bytes`);
  });

  it("refuses an entry bundle larger than its limit", async () => {
    const fetcher = createHttpFetcher({ baseUrl: BASE_URL, fetch: answering(new Uint8Array(101)), maxResponseBytes: 100 });
    await expect(fetcher.readEntryBundle({ index: 0n, width: 256 })).rejects.toThrow(
      `GET ${BASE_URL}tile/entries/000 returned more than 100 bytes`,
    );
  });

  it("passes on a failure that isn't a timeout", async () => {
    const fetcher = createHttpFetcher({ baseUrl: BASE_URL, fetch: async () => Promise.reject(new TypeError("fetch failed")) });
    await expect(fetcher.readCheckpoint()).rejects.toThrow("fetch failed");
  });
});

describe("refusing redirects", () => {
  it("asks fetch not to follow redirects, and fails on a redirect it is given", async () => {
    const calls: (RequestInit | undefined)[] = [];
    const fetcher = createHttpFetcher({
      baseUrl: "https://log.example/",
      fetch: async (_input, init) => {
        calls.push(init);
        return new Response("moved", { status: 302, headers: { location: "http://169.254.169.254/latest" } });
      },
    });
    await expect(fetcher.readCheckpoint()).rejects.toEqual(new Error("GET https://log.example/checkpoint failed with status 302"));
    expect(calls.map((init) => init?.redirect)).toEqual(["error"]);
  });

  it("never sends a request to the host a log redirects to", async () => {
    const reached: string[] = [];
    const elsewhere = createServer((request, response) => {
      reached.push(`${request.url}`);
      response.end("checkpoint\n");
    });
    elsewhere.listen(0, "127.0.0.1");
    await once(elsewhere, "listening");
    const target = elsewhere.address();
    const redirecting = createServer((_request, response) => {
      response.writeHead(302, { location: `http://127.0.0.1:${typeof target === "object" && target !== null ? target.port : 0}/checkpoint` }).end();
    });
    redirecting.listen(0, "127.0.0.1");
    await once(redirecting, "listening");
    const address = redirecting.address();
    try {
      const fetcher = createHttpFetcher({ baseUrl: `http://127.0.0.1:${typeof address === "object" && address !== null ? address.port : 0}/` });
      await expect(fetcher.readCheckpoint()).rejects.toBeInstanceOf(Error);
      expect(reached).toEqual([]);
    } finally {
      redirecting.close();
      elsewhere.close();
    }
  });
});
