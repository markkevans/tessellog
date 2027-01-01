import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { parseCosignerVerifierKey, parsePolicy, type NoteSigner, type NoteVerifier } from "@tessellog/core";
import { startMirroring } from "@tessellog/witness/experimental";
import { createHash } from "node:crypto";

const mirrorKey = "mirror.example.com+cc6a7036+BJSWyHXUlowI5yd34V1olTNDTWGks3uRj9uDhaOFRtIm";
const mirror = parseCosignerVerifierKey(mirrorKey);
if (!mirror.ok) throw new Error(mirror.error);

export const mirroredAppender = (signer: NoteSigner) => {
  const driver = createMemoryDriver();
  const mirroring = startMirroring({ mirrors: [{ url: "https://mirror.example.com/", verifier: mirror.value }], files: driver });
  const appender = createAppender({ driver, signer, onPublished: mirroring.published });
  const shutdown = async () => {
    await appender.shutdown();
    await mirroring.stop();
  };
  return { appender, shutdown };
};

const policy = parsePolicy(`witness mirror ${mirrorKey}\nquorum mirror\n`);
if (!policy.ok) throw new Error(policy.error);

export const mirrorCopyClient = (logVerifier: NoteVerifier) =>
  createLogClient({
    fetcher: createHttpFetcher({
      baseUrl: `https://mirror.example.com/${createHash("sha256").update(logVerifier.name).digest("hex")}/`,
    }),
    origin: logVerifier.name,
    logVerifier,
    witnessPolicy: policy.value,
  });
