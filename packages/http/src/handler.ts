import { EntryTooLargeError, PushbackError, tlogTilesLayout, type Appender, type LogReader } from "@tessellog/appender";
import { entriesPath, readCapped, TILE_WIDTH, tilePath } from "@tessellog/core";

export type LogHandler = (request: Request) => Promise<Response>;

export type LogHandlerOptions = {
  readonly appender: Appender;
  readonly maxEntryBytes?: number;
  readonly publicationTimeout?: number;
  readonly onError?: (error: unknown) => void;
};

const DEFAULT_PUBLICATION_TIMEOUT_MS = 30_000;
const RETRY_PUBLICATION_SECONDS = "10";

const TILE = /^tile\/([0-9]|[1-5][0-9]|6[0-3]|entries)\/((?:x\d{3}\/)*\d{3})(?:\.p\/([1-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5]))?$/;
const MAX_UINT64 = 2n ** 64n - 1n;
const IMMUTABLE = "public, max-age=31536000, immutable";
const ONE_HOUR = "public, max-age=3600";

type Resource = {
  readonly read: (reader: LogReader) => Promise<Uint8Array | undefined>;
  readonly cacheControl: string;
  readonly contentType: string;
};

const text = (status: number, body: string, headers: Record<string, string> = {}): Response =>
  new Response(`${body}\n`, { status, headers: { "content-type": "text/plain; charset=utf-8", ...headers } });

const CHECKPOINT: Resource = {
  read: (reader) => reader.readCheckpoint(),
  cacheControl: "no-cache",
  contentType: "text/plain; charset=utf-8",
};

const tileResource = (path: string): Resource | undefined => {
  const match = TILE.exec(path);
  if (match === null) {
    return undefined;
  }
  const [, level = "", digits = "", partialWidth] = match;
  const index = BigInt(digits.replaceAll("x", "").replaceAll("/", ""));
  if (index > MAX_UINT64) {
    return undefined;
  }
  const address = { index, width: partialWidth === undefined ? TILE_WIDTH : Number(partialWidth) };
  const isBundle = level === "entries";
  const canonical = isBundle ? entriesPath(address) : tilePath({ level: Number(level), ...address });
  if (canonical !== path) {
    return undefined;
  }
  return {
    read: (reader) =>
      isBundle ? reader.readEntryBundle(address) : reader.readTile({ level: Number(level), ...address }),
    cacheControl: partialWidth === undefined ? IMMUTABLE : ONE_HOUR,
    contentType: "application/octet-stream",
  };
};

const withoutBody = async (response: Response): Promise<Response> => {
  const headers = new Headers(response.headers);
  headers.set("content-length", String((await response.arrayBuffer()).byteLength));
  return new Response(null, { status: response.status, headers });
};

const resourceAt = (path: string): Resource | undefined => (path === "checkpoint" ? CHECKPOINT : tileResource(path));

export const createLogHandler = ({
  appender,
  maxEntryBytes = tlogTilesLayout.maxEntryBytes,
  publicationTimeout = DEFAULT_PUBLICATION_TIMEOUT_MS,
  onError = console.error,
}: LogHandlerOptions): LogHandler => {
  const published = (index: bigint): Promise<boolean> => {
    const signal = AbortSignal.timeout(publicationTimeout);
    return appender.awaitPublication(index, { signal }).then(
      () => true,
      (error: unknown) => {
        if (signal.aborted) {
          return false;
        }
        throw error;
      },
    );
  };

  const add = async (request: Request): Promise<Response> => {
    const entry = await readCapped(request.body, maxEntryBytes);
    if (entry === undefined) {
      return text(413, `entries are limited to ${maxEntryBytes} bytes`);
    }
    const { index } = await appender.add(entry);
    return (await published(index))
      ? text(200, index.toString())
      : text(202, index.toString(), { "retry-after": RETRY_PUBLICATION_SECONDS });
  };

  const serve = async (resource: Resource): Promise<Response> => {
    const body = await resource.read(appender.reader);
    return body === undefined
      ? text(404, "not found")
      : new Response(Uint8Array.from(body), {
          headers: {
            "content-type": resource.contentType,
            "cache-control": resource.cacheControl,
            "access-control-allow-origin": "*",
          },
        });
  };

  const allowing = (methods: readonly string[], request: Request, respond: () => Promise<Response>): Promise<Response> =>
    methods.includes(request.method) ? respond() : Promise.resolve(text(405, "method not allowed", { allow: methods.join(", ") }));

  const route = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname.slice(1);
    if (path === "add") {
      return allowing(["POST"], request, () => add(request));
    }
    const resource = resourceAt(path);
    return resource === undefined ? text(404, "not found") : allowing(["GET", "HEAD"], request, () => serve(resource));
  };

  const handle = async (request: Request): Promise<Response> => {
    try {
      return await route(request);
    } catch (error) {
      if (error instanceof PushbackError) {
        return text(503, "the log is busy, try again", { "retry-after": "1" });
      }
      if (error instanceof EntryTooLargeError) {
        return text(413, error.message);
      }
      onError(error);
      return text(500, "internal error");
    }
  };

  return async (request) => {
    const response = await handle(request);
    return request.method === "HEAD" ? withoutBody(response) : response;
  };
};
