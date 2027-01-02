import { createHttpFetcher, createLogClient, type CheckpointStore } from "@tessellog/client";
import { verifierFromKey } from "@tessellog/core";

const browserTrustStore = (name: string): CheckpointStore => ({
  load: async () => localStorage.getItem(name) ?? undefined,
  save: async (signedCheckpoint, replaces) => {
    if ((localStorage.getItem(name) ?? undefined) !== replaces) return false;
    localStorage.setItem(name, signedCheckpoint);
    return true;
  },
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
  const field = (name: string): string => {
    const value = new FormData(form).get(name);
    return typeof value === "string" ? value : "";
  };
  const check = { logUrl: field("logUrl"), logKey: field("logKey"), index: field("index"), entry: field("entry") };
  checkRecord(check).then(
    (message) => result?.replaceChildren(message),
    (error: unknown) => result?.replaceChildren(`could not check: ${error instanceof Error ? error.message : String(error)}`),
  );
});
