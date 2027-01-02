import { createAppender, createMemoryDriver, type Appender } from "@tessellog/appender";
import { generateNoteKey, signerFromKey, verifierFromKey, type NoteVerifier } from "@tessellog/core";
import { createLogHandler } from "@tessellog/http";
import { serveNode } from "@tessellog/http/node";

export const ORIGIN = "example.com/my-log";

export type ServedLog = {
  readonly url: string;
  readonly signerKey: string;
  readonly verifierKey: string;
  readonly logVerifier: NoteVerifier;
  readonly appender: Appender;
  readonly add: (entry: string) => Promise<bigint>;
};

export const logKeys = (name = ORIGIN): { readonly signerKey: string; readonly verifierKey: string } => {
  const keys = generateNoteKey({ name });
  if (!keys.ok) throw new Error(keys.error);
  return keys.value;
};

export const withLog = async (test: (log: ServedLog) => Promise<void>): Promise<void> => {
  const { signerKey, verifierKey } = logKeys();
  const appender = createAppender({
    driver: createMemoryDriver(),
    signer: signerFromKey(signerKey),
    batching: { writeAtSize: 1 },
    checkpointInterval: 10,
  });
  const server = await serveNode({ handler: createLogHandler({ appender }), port: 0, host: "127.0.0.1", onError: console.error });
  const add = async (entry: string): Promise<bigint> => {
    const { index } = await appender.add(new TextEncoder().encode(entry));
    await appender.awaitPublication(index);
    return index;
  };
  try {
    await test({ url: server.url, signerKey, verifierKey, logVerifier: verifierFromKey(verifierKey), appender, add });
  } finally {
    await server.close();
    await appender.shutdown();
  }
};
