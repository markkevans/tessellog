import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { parseCosignerVerifierKey, parsePolicy, type NoteSigner, type NoteVerifier } from "@tessellog/core";
import { createHash } from "node:crypto";

const mirrorKey = "mirror.example.com+cc6a7036+BJSWyHXUlowI5yd34V1olTNDTWGks3uRj9uDhaOFRtIm";
const mirror = parseCosignerVerifierKey(mirrorKey);
if (!mirror.ok) throw new Error(mirror.error);

export const mirroredAppender = (signer: NoteSigner) =>
  createAppender({
    driver: createMemoryDriver(),
    signer,
    mirroring: { mirrors: [{ url: "https://mirror.example.com/", verifier: mirror.value }] },
  });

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
