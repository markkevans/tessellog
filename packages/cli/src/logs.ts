import { createHttpFetcher, createLogClient, type CheckpointStore, type LogClient, type LogFetcher } from "@tessellog/client";
import { createFileCheckpointStore, createFileFetcher } from "@tessellog/client/node";
import type { Context } from "./context.js";
import { readOptionalPolicy, readVerifier } from "./files.js";

export const LOG_OPTIONS = {
  url: { type: "string" },
  dir: { type: "string" },
  "log-key": { type: "string" },
  origin: { type: "string" },
  policy: { type: "string" },
  state: { type: "string" },
} as const;

export type LogChoice = {
  readonly url?: string | undefined;
  readonly dir?: string | undefined;
};

export const fetcherFor = ({ url, dir }: LogChoice, context: Context): LogFetcher | undefined => {
  if (url !== undefined && dir === undefined) {
    return createHttpFetcher({ baseUrl: url });
  }
  if (dir !== undefined && url === undefined) {
    return createFileFetcher({ root: context.path(dir) });
  }
  return undefined;
};

export const trustStoreFor = (state: string | undefined, context: Context): CheckpointStore | undefined =>
  state === undefined ? undefined : createFileCheckpointStore({ path: context.path(state) });

export const clientFor = async (
  {
    fetcher,
    logKey,
    origin,
    policy,
    trustStore,
  }: {
    readonly fetcher: LogFetcher;
    readonly logKey: string;
    readonly origin: string | undefined;
    readonly policy: string | undefined;
    readonly trustStore?: CheckpointStore | undefined;
  },
  context: Context,
): Promise<LogClient> => {
  const logVerifier = await readVerifier(logKey, context);
  const witnessPolicy = await readOptionalPolicy(policy, context);
  return createLogClient({
    fetcher,
    logVerifier,
    ...(origin === undefined ? {} : { origin }),
    ...(witnessPolicy === undefined ? {} : { witnessPolicy }),
    ...(trustStore === undefined ? {} : { trustStore }),
  });
};
