import { encodeBase64, type NoteVerifier } from "@tessellog/core";
import { messageOf, readCapped } from "@tessellog/core/internal";

export const CONFLICT = 409;
export const DECIMAL_SIZE = /^[0-9]+$/;
const DEFAULT_MAX_REPLY_BYTES = 256 * 1024;

export type PeerReply =
  | { readonly kind: "reply"; readonly status: number; readonly ok: boolean; readonly body: string; readonly headers: Headers }
  | { readonly kind: "failed"; readonly error: string };

export type PeerOptions = {
  readonly url: string;
  readonly verifier: NoteVerifier;
  readonly fetch?: typeof fetch | undefined;
  readonly maxReplyBytes?: number;
};

type Peer = {
  readonly url: string;
  readonly description: string;
  readonly fetch: typeof fetch;
  readonly maxReplyBytes: number;
};

export const peerFor = (
  { url, fetch = (input, init) => globalThis.fetch(input, init), maxReplyBytes = DEFAULT_MAX_REPLY_BYTES }: PeerOptions,
  description: string,
): Peer => ({ url, description, fetch, maxReplyBytes });

export const addCheckpointBody = async (
  oldSize: bigint,
  { checkpoint, proof }: { readonly checkpoint: string; readonly proof: (oldSize: bigint) => Promise<readonly Uint8Array[]> },
): Promise<string> => {
  const hashes = oldSize === 0n ? [] : await proof(oldSize);
  return `old ${oldSize}\n${hashes.map((hash) => `${encodeBase64(hash)}\n`).join("")}\n${checkpoint}`;
};

const withTrailingSlash = (url: string): string => (url.endsWith("/") ? url : `${url}/`);

export const postToPeer = async ({ url, description, fetch, maxReplyBytes }: Peer, path: string, init: RequestInit): Promise<PeerReply> => {
  const response = await fetch(new URL(path, withTrailingSlash(url)).toString(), { ...init, method: "POST", redirect: "error" }).catch(
    (error: unknown) => new Error(messageOf(error)),
  );
  if (response instanceof Error) {
    return { kind: "failed", error: `${description} is unreachable: ${response.message}` };
  }
  if (response.status >= 300 && response.status < 400) {
    return { kind: "failed", error: `${description} answered with a redirect (status ${response.status}), which it must not do` };
  }
  const reply = await readCapped(response.body, maxReplyBytes);
  return reply === undefined
    ? { kind: "failed", error: `${description} sent a reply larger than ${maxReplyBytes} bytes` }
    : { kind: "reply", status: response.status, ok: response.ok, body: new TextDecoder().decode(reply), headers: response.headers };
};
