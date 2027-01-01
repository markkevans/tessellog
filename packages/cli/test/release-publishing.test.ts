import { leafHash, parsePolicy, signNote, type OpenedCheckpoint, type Policy, type Result } from "@tessellog/core";
import { verifyTlogProof } from "@tessellog/core/experimental";
import { describe, expect, it, vi } from "vitest";
import { publishRelease, verifyDownload, type PublishedRelease } from "../src/experimental.js";
import { UNMET_POLICY } from "./run.js";
import {
  artifactBytes,
  LOG_ORIGIN,
  LOG_URL,
  logKeys,
  maintainer,
  releaseOf,
  thief,
  withReleaseLog,
  type ReleaseLog,
} from "./release-log.js";


const published = async (log: ReleaseLog, version = "1.2.0"): Promise<PublishedRelease> => {
  const release = await publishRelease({
    manifest: releaseOf(version),
    publisher: maintainer.signer,
    logUrl: LOG_URL, logVerifier: logKeys.verifier,
    client: log.client, proofs: log.proofs,
    fetch: log.fetch,
  });
  if (release.kind !== "published") throw new Error(release.error);
  return release.release;
};

const verify = (release: PublishedRelease, overrides: Partial<Parameters<typeof verifyDownload>[0]> = {}) =>
  verifyDownload({
    artifact: { name: "widget-1.2.0.tar.gz", bytes: artifactBytes("widget-1.2.0.tar.gz") },
    manifest: release.manifest,
    proof: release.proof,
    publisher: maintainer.verifier,
    logVerifier: logKeys.verifier,
    project: "example.com/widget",
    ...overrides,
  });

const policyOf = (text: string): Policy => {
  const parsed = parsePolicy(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
};

describe("publishing a release", () => {
  it("logs the signed manifest and returns a proof for it", () =>
    withReleaseLog(async (log) => {
      const release = await published(log);
      expect(release.index).toBe(0n);
      expect(release.manifest).toMatch(/^tessellog\/release\/v1\nproject example\.com\/widget\nversion 1\.2\.0\n/);
      expect(release.manifest).toContain("\n\n— example.com/widget/releases ");
      const logged = await verifyTlogProof({
        proof: release.proof,
        leafHash: leafHash(new TextEncoder().encode(release.manifest)),
        origin: LOG_ORIGIN,
        logVerifier: logKeys.verifier,
      });
      expect(logged).toMatchObject({ kind: "verified", index: 0n });
    }));

  it("refuses a publisher key whose name is not a key name", () =>
    withReleaseLog(async (log) => {
      const misnamed = { ...maintainer.signer, name: "widget releases" };
      await expect(
        publishRelease({ manifest: releaseOf("1.2.0"), publisher: misnamed, logUrl: LOG_URL, logVerifier: logKeys.verifier, client: log.client, proofs: log.proofs, fetch: log.fetch }),
      ).rejects.toThrow(new RangeError("invalid signer name widget releases"));
    }));

  it("reports a log that refuses the release", () =>
    withReleaseLog(async (log) => {
      const refusing: typeof fetch = async () => new Response("pushback\n", { status: 503 });
      expect(
        await publishRelease({ manifest: releaseOf("1.2.0"), publisher: maintainer.signer, logUrl: LOG_URL, logVerifier: logKeys.verifier, client: log.client, proofs: log.proofs, fetch: refusing }),
      ).toEqual({ kind: "failed", error: "the log refused the release: 503 pushback" });
    }));

  it("reports a log that answers without an index", () =>
    withReleaseLog(async (log) => {
      const confused: typeof fetch = async () => new Response("ok\n");
      expect(
        await publishRelease({ manifest: releaseOf("1.2.0"), publisher: maintainer.signer, logUrl: LOG_URL, logVerifier: logKeys.verifier, client: log.client, proofs: log.proofs, fetch: confused }),
      ).toEqual({ kind: "failed", error: "the log did not return an index: ok" });
    }));

  it("is incomplete when the log times out before publishing the release", () =>
    withReleaseLog(async (log) => {
      await vi.waitFor(async () => expect((await log.client.latestCheckpoint()).ok).toBe(true));
      const slow: typeof fetch = async () => new Response("7\n", { status: 202 });
      expect(
        await publishRelease({ manifest: releaseOf("1.2.0"), publisher: maintainer.signer, logUrl: LOG_URL, logVerifier: logKeys.verifier, client: log.client, proofs: log.proofs, fetch: slow }),
      ).toEqual({ kind: "incomplete", error: "the log has not yet published the release at index 7" });
    }));

  it("fails when the log times out with an index whose leaf is another entry", () =>
    withReleaseLog(async (log) => {
      const other = await log.appender.add(new TextEncoder().encode("someone else's entry"));
      await log.appender.awaitPublication(other.index);
      const misdirecting: typeof fetch = async (input, init) => {
        await log.fetch(input, init);
        return new Response("0\n", { status: 202 });
      };
      expect(
        await publishRelease({ manifest: releaseOf("1.2.0"), publisher: maintainer.signer, logUrl: LOG_URL, logVerifier: logKeys.verifier, client: log.client, proofs: log.proofs, fetch: misdirecting }),
      ).toEqual({
        kind: "failed",
        error: "the log's proof does not show the release: inclusion proof does not lead to the checkpoint: calculated root does not match expected root",
      });
    }));

  it("fails when the log's checkpoint can't be trusted", () =>
    withReleaseLog(async (log) => {
      const client = { ...log.client, latestCheckpoint: async (): Promise<Result<OpenedCheckpoint>> => ({ ok: false, error: "note has no verifiable signatures" }) };
      expect(
        await publishRelease({ manifest: releaseOf("1.2.0"), publisher: maintainer.signer, logUrl: LOG_URL, logVerifier: logKeys.verifier, client, proofs: log.proofs, fetch: log.fetch }),
      ).toEqual({ kind: "failed", error: "note has no verifiable signatures" });
    }));

  it("refuses a proof from a checkpoint the inclusion check did not see", () =>
    withReleaseLog(async (log) =>
      withReleaseLog(async (fork) => {
        const other = await fork.appender.add(new TextEncoder().encode("someone else's entry"));
        await fork.appender.awaitPublication(other.index);
        expect(
          await publishRelease({ manifest: releaseOf("1.2.0"), publisher: maintainer.signer, logUrl: LOG_URL, logVerifier: logKeys.verifier, client: log.client, proofs: fork.proofs, fetch: log.fetch }),
        ).toEqual({
          kind: "failed",
          error: "the log's proof does not show the release: inclusion proof does not lead to the checkpoint: calculated root does not match expected root",
        });
      }),
    ));

  it("is incomplete when the log's proof does not meet the witness policy", () =>
    withReleaseLog(async (log) => {
      expect(
        await publishRelease({
          manifest: releaseOf("1.2.0"),
          publisher: maintainer.signer,
          logUrl: LOG_URL,
          logVerifier: logKeys.verifier,
          witnessPolicy: policyOf(UNMET_POLICY),
          client: log.client, proofs: log.proofs,
          fetch: log.fetch,
        }),
      ).toEqual({ kind: "incomplete", error: "checkpoint does not satisfy the witness policy: cosigned by no witnesses" });
    }));

  it("reports a proof the log cannot give", () =>
    withReleaseLog(async (log) => {
      const proofs = { make: async (): Promise<Result<Uint8Array>> => ({ ok: false, error: "missing tile tile/0/000" }) };
      expect(
        await publishRelease({ manifest: releaseOf("1.2.0"), publisher: maintainer.signer, logUrl: LOG_URL, logVerifier: logKeys.verifier, client: log.client, proofs, fetch: log.fetch }),
      ).toEqual({ kind: "failed", error: "missing tile tile/0/000" });
    }));
});

describe("verifying a download before installing it", () => {
  it("accepts the artifact the maintainer released", () =>
    withReleaseLog(async (log) => {
      expect(await verify(await published(log))).toEqual({
        verdict: "verified",
        message:
          "verified: widget-1.2.0.tar.gz is example.com/widget 1.2.0, signed by example.com/widget/releases and logged at index 0 of releases.example",
      });
    }));

  it.each([
    [
      "a tampered artifact",
      { artifact: { name: "widget-1.2.0.tar.gz", bytes: new TextEncoder().encode("backdoored") } },
      "failed: widget-1.2.0.tar.gz does not match the manifest",
    ],
    [
      "an artifact the release does not include",
      { artifact: { name: "widget-9.9.9.tar.gz", bytes: artifactBytes("widget-9.9.9.tar.gz") } },
      "failed: widget-9.9.9.tar.gz is not part of example.com/widget 1.2.0",
    ],
    [
      "a manifest signed by someone else's key",
      { publisher: thief.verifier },
      "failed: the manifest is not signed by example.com/widget/releases: note has no verifiable signatures",
    ],
    [
      "a proof from another log",
      { logVerifier: maintainer.verifier },
      "failed: the manifest is not proven to be in the log: note has no verifiable signatures",
    ],
  ])("refuses %s", (_, overrides, message) =>
    withReleaseLog(async (log) => {
      expect(await verify(await published(log), overrides)).toEqual({ verdict: "failed", message });
    }));

  it("refuses a manifest the log never saw", () =>
    withReleaseLog(async (log) => {
      const first = await published(log, "1.2.0");
      const second = await published(log, "1.2.1");
      expect(await verify({ ...second, proof: first.proof }, { artifact: { name: "widget-1.2.1.tar.gz", bytes: artifactBytes("widget-1.2.1.tar.gz") } })).toEqual({
        verdict: "failed",
        message:
          "failed: the manifest is not proven to be in the log: inclusion proof does not lead to the checkpoint: calculated root does not match expected root",
      });
    }));

  it("refuses a note the maintainer signed that is not a release manifest", () =>
    withReleaseLog(async (log) => {
      const release = await published(log);
      const note = await signNote({ text: "lunch at noon\n", signers: [maintainer.signer] });
      expect(await verify({ ...release, manifest: note.ok ? note.value : "" })).toEqual({
        verdict: "failed",
        message: "failed: release manifest is not a tessellog/release/v1 manifest",
      });
    }));

  it("is incomplete when the witness policy is not met", () =>
    withReleaseLog(async (log) => {
      const report = await verify(await published(log), {
        witnessPolicy: policyOf(UNMET_POLICY),
      });
      expect(report).toEqual({
        verdict: "incomplete",
        message: "incomplete: checkpoint does not satisfy the witness policy: cosigned by no witnesses",
      });
    }));
});

describe("checking which project a release belongs to", () => {
  it("refuses a release published under another project, even one listing the same file", () =>
    withReleaseLog(async (log) => {
      const release = await published(log);
      expect(await verify(release, { project: "example.com/gadget" })).toEqual({
        verdict: "failed",
        message: "failed: the manifest is for example.com/widget, not example.com/gadget",
      });
    }));
});
