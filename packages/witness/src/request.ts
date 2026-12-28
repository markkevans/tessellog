import { decodeBase64, HASH_BYTES, type Result } from "@tessellog/core";

const OLD_SIZE_LINE = /^old (0|[1-9][0-9]*)$/;
export const MAX_PROOF_HASHES = 63;
export const SEPARATOR = "\n\n";

export type AddCheckpointRequest = {
  readonly oldSize: bigint;
  readonly proof: readonly Uint8Array[];
  readonly checkpoint: Uint8Array;
  readonly origin: string;
};

export const decodeUtf8 = (bytes: Uint8Array | undefined): string | undefined => {
  try {
    return bytes === undefined ? undefined : new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
};

export const decodeHash = (line: string): Uint8Array | undefined => {
  const hash = decodeBase64(line);
  return hash?.length === HASH_BYTES ? hash : undefined;
};

export const parseAddCheckpoint = (body: Uint8Array): Result<AddCheckpointRequest> => {
  const text = decodeUtf8(body);
  if (text === undefined || !text.includes(SEPARATOR)) {
    return { ok: false, error: "request must hold an old size, a proof and a checkpoint" };
  }
  const split = text.indexOf(SEPARATOR);
  const [oldLine = "", ...proofText] = text.slice(0, split).split("\n");
  const oldSize = OLD_SIZE_LINE.exec(oldLine)?.[1];
  const proof = proofText.map(decodeHash).filter((hash): hash is Uint8Array => hash !== undefined);
  if (oldSize === undefined || proofText.length > MAX_PROOF_HASHES || proof.length < proofText.length) {
    return { ok: false, error: "malformed old size or consistency proof" };
  }
  const checkpointText = text.slice(split + SEPARATOR.length);
  return {
    ok: true,
    value: {
      oldSize: BigInt(oldSize),
      proof,
      checkpoint: new TextEncoder().encode(checkpointText),
      origin: checkpointText.slice(0, checkpointText.indexOf("\n")),
    },
  };
};
