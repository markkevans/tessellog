import { tilePath, TILE_WIDTH, HASH_BYTES } from "@tessellog/core";
import { readCapped } from "@tessellog/core/internal";
import type { LogFetcher } from "./fetcher.js";
import { tlogTilesClientLayout, type BundleLayout } from "./layouts.js";
import { withFullTileFallback } from "./partial-fallback.js";

const NOT_FOUND = 404;
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
const MAX_CHECKPOINT_BYTES = 1024 * 1024;
const MAX_TILE_BYTES = TILE_WIDTH * HASH_BYTES;

const withTrailingSlash = (url: string): string => (url.endsWith("/") ? url : `${url}/`);

export const createHttpFetcher = ({
  baseUrl,
  fetch: fetchImpl = (input, init) => globalThis.fetch(input, init),
  layout = tlogTilesClientLayout,
  timeout = DEFAULT_TIMEOUT_MS,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES,
}: {
  readonly baseUrl: string;
  readonly fetch?: typeof fetch;
  readonly layout?: BundleLayout;
  readonly timeout?: number;
  readonly maxResponseBytes?: number;
}): LogFetcher => {
  const base = withTrailingSlash(baseUrl);
  const get = async (path: string, limit: number): Promise<Uint8Array | undefined> => {
    const url = new URL(path, base).toString();
    const signal = AbortSignal.timeout(timeout);
    const response = await fetchImpl(url, { signal, redirect: "error" }).catch((error: unknown) => {
      throw signal.aborted ? new Error(`GET ${url} timed out after ${timeout} ms`) : error;
    });
    if (response.status === NOT_FOUND) {
      return undefined;
    }
    if (!response.ok) {
      throw new Error(`GET ${url} failed with status ${response.status}`);
    }
    const body = await readCapped(response.body, limit);
    if (body === undefined) {
      throw new Error(`GET ${url} returned more than ${limit} bytes`);
    }
    return body;
  };
  return withFullTileFallback({
    readCheckpoint: () => get("checkpoint", MAX_CHECKPOINT_BYTES),
    readTile: (address) => get(tilePath(address), MAX_TILE_BYTES),
    readEntryBundle: (address) => get(layout.entriesPath(address), maxResponseBytes),
  }, layout);
};
