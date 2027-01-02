import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppender } from "@tessellog/appender";
import { createLogClient } from "@tessellog/client";
import { createTlogProofMaker } from "@tessellog/client/experimental";
import { createFileFetcher } from "@tessellog/client/node";
import {
  generateCosignerKey,
  generateNoteKey,
  leafHash,
  openNote,
  parseCosignerKey,
  parseCosignerVerifierKey,
  parseSignerKey,
  parseVerifierKey,
  signNote,
} from "@tessellog/core";
import { parseTlogProof, verifyTlogProof } from "@tessellog/core/experimental";
import { openPosixDriver } from "@tessellog/driver-posix";

const entryPoints = {
  "@tessellog/core": "leafHash",
  "@tessellog/core/internal": "readCapped",
  "@tessellog/core/experimental": "verifyTlogProof",
  "@tessellog/appender": "createAppender",
  "@tessellog/appender/internal": "sameContent",
  "@tessellog/driver-object-store/internal": "requireLogFormat",
  "@tessellog/appender/driver": "TreeStateChangedError",
  "@tessellog/client": "createLogClient",
  "@tessellog/client/node": "createFileFetcher",
  "@tessellog/client/experimental": "createTlogProofMaker",
  "@tessellog/witness": "createWitness",
  "@tessellog/witness/experimental": "createMirror",
  "@tessellog/http": "createLogHandler",
  "@tessellog/http/node": "serveNode",
  "@tessellog/static-ct": "encodeTileLeaf",
  "@tessellog/driver-object-store": "createObjectStoreDriver",
  "@tessellog/driver-posix": "openPosixDriver",
  "@tessellog/driver-aws": "openAwsDriver",
  "@tessellog/driver-cloudflare": "openCloudflareDriver",
  "@tessellog/signer-aws-kms": "createKmsSigner",
  "@tessellog/audit-trail": "createAuditRecorder",
  "@tessellog/audit-trail/node": "createFileEvidenceStore",
  "@tessellog/audit-trail/strands": "recordAgent",
  "@tessellog/audit-trail/experimental": "auditEvidence",
  "@tessellog/cli/experimental": "publishRelease",
};

for (const [specifier, name] of Object.entries(entryPoints)) {
  const module = await import(specifier);
  assert.equal(typeof module[name], "function", `${specifier} exports ${name}`);
}

const unwrap = (result) => {
  assert.ok(result.ok, result.error);
  return result.value;
};

const witnessKeys = unwrap(generateCosignerKey({ name: "witness.example/smoke", algorithm: "ml-dsa-44" }));
const checkpoint = "example.com/smoke\n0\n47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=\n";
const cosigned = unwrap(await signNote({ text: checkpoint, signers: [unwrap(parseCosignerKey(witnessKeys.signerKey))] }));
const witnessed = unwrap(
  await openNote({ message: new TextEncoder().encode(cosigned), verifiers: [unwrap(parseCosignerVerifierKey(witnessKeys.verifierKey))] }),
);
assert.deepEqual(witnessed.verifiedSignatures.map(({ name }) => name), ["witness.example/smoke"]);

const keys = unwrap(generateNoteKey({ name: "example.com/smoke" }));
const directory = await mkdtemp(join(tmpdir(), "tessellog-smoke-"));
try {
  const driver = await openPosixDriver({ root: directory });
  const appender = createAppender({ driver, signer: unwrap(parseSignerKey(keys.signerKey)), batching: { writeAtSize: 1 } });
  const entry = new TextEncoder().encode("hello from a packed tarball");
  const { index } = await appender.add(entry);
  const published = appender.awaitPublication(index);
  await appender.shutdown();
  await published;
  await driver.close();

  const logVerifier = unwrap(parseVerifierKey(keys.verifierKey));
  const client = createLogClient({
    fetcher: createFileFetcher({ root: directory }),
    origin: "example.com/smoke",
    logVerifier,
  });
  const opened = unwrap(await client.latestCheckpoint());
  assert.equal(opened.checkpoint.size, 1n);

  const proof = unwrap(await createTlogProofMaker({ fetcher: createFileFetcher({ root: directory }), origin: "example.com/smoke", logVerifier }).make({ index }));
  assert.equal(unwrap(parseTlogProof(proof)).index, index);
  const verify = (logged) =>
    verifyTlogProof({ proof, leafHash: leafHash(logged), origin: "example.com/smoke", logVerifier });
  assert.equal((await verify(entry)).kind, "verified");
  assert.equal((await verify(new TextEncoder().encode("something else"))).kind, "failed");
} finally {
  await rm(directory, { recursive: true, force: true });
}

{
  const { createAuditRecorder, createMemoryEvidenceStore } = await import("@tessellog/audit-trail");
  const { auditEvidence, exportSession } = await import("@tessellog/audit-trail/experimental");
  const { createMemoryDriver } = await import("@tessellog/appender");
  const logKeys = unwrap(generateNoteKey({ name: "example.com/audit-smoke" }));
  const actorKeys = unwrap(generateNoteKey({ name: "smoke-actor" }));
  const appender = createAppender({
    driver: createMemoryDriver(),
    signer: unwrap(parseSignerKey(logKeys.signerKey)),
    batching: { writeAtSize: 1 },
    checkpointInterval: 10,
  });
  const store = createMemoryEvidenceStore();
  const session = await createAuditRecorder({ appender, store, signer: unwrap(parseSignerKey(actorKeys.signerKey)) }).startSession("smoke");
  const { index } = await session.record("note", { text: "packed and installed" });
  await appender.awaitPublication(index);
  const logVerifier = unwrap(parseVerifierKey(logKeys.verifierKey));
  const evidence = unwrap(await exportSession({ store, proofs: createTlogProofMaker({ fetcher: appender.reader, logVerifier }), session: "smoke" }));
  const report = await auditEvidence({ evidence, logVerifier, actorVerifiers: [unwrap(parseVerifierKey(actorKeys.verifierKey))] });
  assert.equal(report.verdict, "verified", report.message);
  await appender.shutdown();
}
