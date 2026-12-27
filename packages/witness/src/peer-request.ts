import { messageOf, readCapped } from "@tessellog/core";

export type PeerReply =
  | { readonly kind: "reply"; readonly status: number; readonly ok: boolean; readonly body: string; readonly headers: Headers }
  | { readonly kind: "failed"; readonly error: string };

export type Peer = {
  readonly url: string;
  readonly description: string;
  readonly fetch: typeof fetch;
  readonly maxReplyBytes: number;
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
