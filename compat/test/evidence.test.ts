import { cp, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAppender } from "@tessellog/appender";
import { createAuditRecorder, createObjectEvidenceStore, type EvidenceStore } from "@tessellog/audit-trail";
import { auditEvidence, exportSession } from "@tessellog/audit-trail/experimental";
import { createFileEvidenceStore } from "@tessellog/audit-trail/node";
import { createTlogProofMaker } from "@tessellog/client/experimental";
import { signerFromKey, verifierFromKey } from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";
import { describe, expect, it } from "vitest";
import {
  actorSigner,
  actorVerifier,
  CLOSED_SESSION,
  copyEvidence,
  dumpObjects,
  fixedClock,
  loadObjects,
  OBJECTS_PREFIX,
  objectsHolding,
  OPEN_SESSION,
} from "../writers/evidence.js";
import { SIGNER_KEY, VERIFIER_KEY } from "../writers/log.js";

const FIXTURES = fileURLToPath(new URL("../format-1/evidence", import.meta.url));

const withCopy = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await mkdtemp(join(tmpdir(), "tessellog-compat-evidence-"));
  try {
    await cp(FIXTURES, root, { recursive: true });
    await test(root);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  }
};

const filesIn = async (root: string): Promise<ReadonlyMap<string, string>> => {
  const names = (await readdir(root, { recursive: true, withFileTypes: true })).filter((found) => found.isFile());
  const files = await Promise.all(
    names.map(async (found) => {
      const path = join(found.parentPath, found.name);
      return [path.slice(root.length + 1), await readFile(path, "utf8")] as const;
    }),
  );
  return new Map([...files].sort(([a], [b]) => a.localeCompare(b)));
};

const fixtureObjects = async (root: string): Promise<unknown> => JSON.parse(await readFile(join(root, "objects.json"), "utf8"));

const fixtureStore = (root: string): Promise<EvidenceStore> => createFileEvidenceStore({ root: join(root, "files") });

type Opened = (root: string) => Promise<EvidenceStore>;

const stores: readonly (readonly [string, Opened])[] = [
  ["file", fixtureStore],
  ["object", async (root) => createObjectEvidenceStore({ objects: await loadObjects(await fixtureObjects(root)), prefix: OBJECTS_PREFIX })],
];

const verdicts = async (root: string, store: EvidenceStore): Promise<readonly string[]> => {
  const driver = await openPosixDriver({ root: join(root, "log") });
  const appender = createAppender({ driver, signer: signerFromKey(SIGNER_KEY), batching: { writeAtSize: 1 }, checkpointInterval: 10 });
  try {
    const recorder = createAuditRecorder({ appender, store, signer: actorSigner, clock: fixedClock() });
    await expect(recorder.resumeSession(CLOSED_SESSION)).rejects.toEqual(new RangeError(`session ${CLOSED_SESSION} is closed`));
    const open = await recorder.resumeSession(OPEN_SESSION);
    await open.record("model_response", { text: "It is in transit." });
    const { index } = await open.close();
    await appender.awaitPublication(index);
    const proofs = createTlogProofMaker({ fetcher: appender.reader, logVerifier: verifierFromKey(VERIFIER_KEY) });
    return await Promise.all(
      [CLOSED_SESSION, OPEN_SESSION].map(async (session) => {
        const evidence = await exportSession({ store, proofs, session });
        if (!evidence.ok) throw new Error(evidence.error);
        const report = await auditEvidence({ evidence: evidence.value, logVerifier: verifierFromKey(VERIFIER_KEY), actorVerifiers: [actorVerifier], requireClosed: true });
        return `${report.verdict}: ${report.message}`;
      }),
    );
  } finally {
    await appender.shutdown();
    await driver.close();
  }
};

describe("format 1 of the evidence stores", () => {
  it("is what this release writes, byte for byte", async () => {
    const root = await mkdtemp(join(tmpdir(), "tessellog-compat-evidence-"));
    try {
      await copyEvidence(await fixtureStore(FIXTURES), await createFileEvidenceStore({ root }));
      expect(await filesIn(root)).toEqual(await filesIn(join(FIXTURES, "files")));
      expect(await dumpObjects(await objectsHolding(await fixtureStore(FIXTURES)))).toEqual(await fixtureObjects(FIXTURES));
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it.each(stores)("lets the %s store finish an interrupted event, carry on and close its session, with evidence that audits", (_, opened) =>
    withCopy(async (root) => {
      expect(await verdicts(root, await opened(root))).toEqual([
        expect.stringMatching(/^verified: /),
        expect.stringMatching(/^verified: /),
      ]);
    }), 30_000);

  it("opens a file store written before format markers as format 1, and marks it", () =>
    withCopy(async (root) => {
      await rm(join(root, "files", ".format"));
      expect(await (await fixtureStore(root)).read(CLOSED_SESSION)).toHaveLength(3);
      expect(await readFile(join(root, "files", ".format"), "utf8")).toBe("tessellog evidence format 1\n");
    }));
});
