import { createHttpFetcher, createLogClient, type CheckpointStore } from "@tessellog/client";
import { formatCheckpoint, parseCheckpoint, verifierFromKey } from "@tessellog/core";

const browserTrustStore = (name: string): CheckpointStore => ({
  load: async () => {
    const saved = localStorage.getItem(name);
    if (saved === null) {
      return undefined;
    }
    const parsed = parseCheckpoint(saved);
    if (!parsed.ok) {
      throw new Error(`the saved checkpoint is damaged: ${parsed.error}`);
    }
    return parsed.value;
  },
  save: async (checkpoint) => localStorage.setItem(name, formatCheckpoint(checkpoint)),
});

export type Check = {
  readonly logUrl: string;
  readonly logKey: string;
  readonly index: string;
  readonly entry: string;
};

export const checkRecord = async ({ logUrl, logKey, index, entry }: Check): Promise<string> => {
  const logVerifier = verifierFromKey(logKey);
  const client = createLogClient({
    fetcher: createHttpFetcher({ baseUrl: logUrl }),
    logVerifier,
    trustStore: browserTrustStore(`tessellog:${logVerifier.name}`),
  });
  const verified = await client.verifyEntry({ entry: new TextEncoder().encode(entry), index: BigInt(index) });
  return verified.ok
    ? `verified: entry ${index} is in ${verified.value.origin} (checkpoint size ${verified.value.size})`
    : `not verified: ${verified.error}`;
};

const form = document.querySelector("form");
const result = document.querySelector("output");
form?.addEventListener("submit", (event) => {
  event.preventDefault();
  const field = (name: string): string => String(new FormData(form).get(name) ?? "");
  const check = { logUrl: field("logUrl"), logKey: field("logKey"), index: field("index"), entry: field("entry") };
  checkRecord(check).then(
    (message) => result?.replaceChildren(message),
    (error: Error) => result?.replaceChildren(`could not check: ${error.message}`),
  );
});
