import { describe, expect, it } from "vitest";
import { checkEvidence, checkProof, type EvidenceCheck } from "../verifier/check.js";
import { keyPair, sessionEvidence } from "./fixtures/evidence.js";
import { entryOf, POLICY_WITNESS_KEYS, signedProof } from "./fixtures/signed-proof.js";

const policyOf = (ids: readonly (keyof typeof POLICY_WITNESS_KEYS)[]): string =>
  [...ids.map((id) => `witness ${id} ${POLICY_WITNESS_KEYS[id]}`), `group needed ${ids.length} ${ids.join(" ")}`, "quorum needed", ""].join("\n");

const proofChecks = (overrides: Partial<Parameters<typeof checkProof>[0]> = {}) => ({
  proof: signedProof.proof,
  logKey: signedProof.logVerifierKey,
  entry: entryOf(signedProof.index),
  ...overrides,
});

describe("checking an offline proof in the browser", () => {
  it("verifies Go's proof for the entry it names", async () => {
    expect(await checkProof(proofChecks())).toEqual({
      verdict: "verified",
      lines: [
        "verified: entry 3 is in example.com/log at size 5",
        "warning: no witness policy was given, so nothing shows that the log showed everyone the same history. Whoever runs the log could have rebuilt it.",
      ],
    });
  });

  it("verifies against a leaf hash instead of the entry", async () => {
    const { entry: _entry, ...withoutEntry } = proofChecks();
    expect(await checkProof({ ...withoutEntry, leafHash: signedProof.leafHash })).toMatchObject({ verdict: "verified" });
  });

  it("fails for a different entry", async () => {
    const checked = await checkProof(proofChecks({ entry: entryOf(2) }));
    expect(checked.verdict).toBe("failed");
    expect(checked.lines[0]).toMatch(/^failed: inclusion proof does not lead to the checkpoint/);
  });

  it("fails when the checkpoint was signed by another key", async () => {
    const checked = await checkProof(proofChecks({ logKey: keyPair("example.com/log").verifierKey }));
    expect(checked.verdict).toBe("failed");
  });

  it("verifies with no warning when the witnesses in the policy cosigned", async () => {
    expect(await checkProof(proofChecks({ policy: policyOf(["x1", "x2"]) }))).toEqual({
      verdict: "verified",
      lines: ["verified: entry 3 is in example.com/log at size 5"],
    });
  });

  it("is incomplete when the policy needs a witness that did not cosign", async () => {
    const checked = await checkProof(proofChecks({ policy: policyOf(["x1", "y1"]) }));
    expect(checked.verdict).toBe("incomplete");
    expect(checked.lines[0]).toMatch(/^incomplete: checkpoint does not satisfy the witness policy/);
  });

  it("uses the origin it is given rather than the key's name", async () => {
    const checked = await checkProof(proofChecks({ origin: "example.com/other" }));
    expect(checked.verdict).toBe("failed");
  });

  it("treats blank form fields as not given", async () => {
    expect(await checkProof(proofChecks({ policy: " \n", leafHash: "  ", origin: " " }))).toMatchObject({ verdict: "verified" });
  });

  it("ignores spaces and newlines around pasted keys, hashes and names", async () => {
    const { entry: _entry, ...withoutEntry } = proofChecks();
    const checked = await checkProof({
      ...withoutEntry,
      logKey: ` ${signedProof.logVerifierKey}\n`,
      leafHash: ` ${signedProof.leafHash}\n`,
      origin: " example.com/log\n",
    });
    expect(checked.lines[0]).toBe("verified: entry 3 is in example.com/log at size 5");
  });

  it.each([
    ["no proof file was chosen", { proof: undefined }, /^cannot check: choose a proof file$/],
    ["the log key is malformed", { logKey: "not a key" }, /^cannot check: the log key is not a verifier key: /],
    ["the policy is malformed", { policy: "quorum nobody\n" }, /^cannot check: the witness policy is invalid: /],
    ["it has both an entry and a leaf hash", { leafHash: signedProof.leafHash }, /^cannot check: give either an entry or a leaf hash, not both$/],
    ["the leaf hash is not 64 hex digits", { entry: undefined, leafHash: "abcd" }, /^cannot check: a leaf hash must be 64 hex digits$/],
    ["it has neither an entry nor a leaf hash", { entry: undefined }, /^cannot check: give either an entry or a leaf hash$/],
  ] as const)("cannot check when %s", async (_name, overrides, message) => {
    const checked = await checkProof(proofChecks(overrides));
    expect(checked.verdict).toBe("cannot-check");
    expect(checked.lines).toHaveLength(1);
    expect(checked.lines[0]).toMatch(message);
  });
});

const evidenceChecks = async (overrides: Partial<EvidenceCheck> = {}): Promise<EvidenceCheck> => {
  const { evidence, logKey, actorKey } = await sessionEvidence();
  return { evidence, logKey, actorKeys: actorKey, requireClosed: false, ...overrides };
};

const UNMET_POLICY = `witness X1 ${POLICY_WITNESS_KEYS.x1}\nquorum X1\n`;

describe("checking audit evidence in the browser", () => {
  it("verifies a session whose events all check out, with the warning that no policy was given", async () => {
    expect(await checkEvidence(await evidenceChecks())).toEqual({
      verdict: "verified",
      lines: [
        "verified: 3 events of session refund-1042 by support-agent are in audit.example/log and match their records, but the session has no closing event, so later events may have been left out",
        "warning: no witness policy was given, so nothing shows that the log showed everyone the same history. Whoever runs the log could have rebuilt it.",
      ],
    });
  });

  it("fails, listing every problem, when records were changed", async () => {
    const { evidence, logKey, actorKey } = await sessionEvidence();
    const edited = evidence.replaceAll("decision", "remark");
    expect(await checkEvidence({ evidence: edited, logKey, actorKeys: actorKey, requireClosed: false })).toEqual({
      verdict: "failed",
      lines: ["failed: event 1: support-agent did not attest this record", "also: event 2: support-agent did not attest this record"],
    });
  });

  it("fails when closure is required and the session wasn't closed", async () => {
    expect(await checkEvidence(await evidenceChecks({ requireClosed: true }))).toEqual({
      verdict: "failed",
      lines: ["failed: session refund-1042 has no closing event: its last event is 2, so events after it may have been left out"],
    });
  });

  it("is incomplete when the checkpoints lack the witnesses the policy requires", async () => {
    const checked = await checkEvidence(await evidenceChecks({ policy: UNMET_POLICY }));
    expect(checked.verdict).toBe("incomplete");
    expect(checked.lines[0]).toMatch(/^incomplete: event 0: checkpoint does not satisfy the witness policy/);
  });

  it("checks the log name it is given", async () => {
    const checked = await checkEvidence(await evidenceChecks({ origin: " audit.example/other\n" }));
    expect(checked.lines[0]).toMatch(/^failed: event 0: checkpoint origin audit\.example\/log does not match audit\.example\/other/);
  });

  it("takes one actor key per line, ignoring blank lines", async () => {
    const checks = await evidenceChecks();
    const actorKeys = `${keyPair("billing-agent").verifierKey}\n\n  ${checks.actorKeys}  \n`;
    expect(await checkEvidence({ ...checks, actorKeys, origin: "", policy: "\n" })).toMatchObject({ verdict: "verified" });
  });

  it("names the first malformed actor key", async () => {
    const checks = await evidenceChecks();
    const checked = await checkEvidence({ ...checks, actorKeys: `${checks.actorKeys}\nbad key\nworse key` });
    expect(checked.lines).toEqual([expect.stringMatching(/^cannot check: actor key 2 is not a verifier key: /)]);
  });

  it.each([
    ["no evidence file was chosen", { evidence: undefined }, /^cannot check: choose an evidence file$/],
    ["the log key is malformed", { logKey: "not a key" }, /^cannot check: the log key is not a verifier key: /],
    ["there are no actor keys", { actorKeys: " \n " }, /^cannot check: give the verifier key of at least one actor$/],
    ["an actor key is malformed", { actorKeys: "not a key" }, /^cannot check: actor key 1 is not a verifier key: /],
    ["the policy is malformed", { policy: "quorum nobody\n" }, /^cannot check: the witness policy is invalid: /],
  ] as const)("cannot check when %s", async (_name, overrides, message) => {
    const checked = await checkEvidence(await evidenceChecks(overrides));
    expect(checked.verdict).toBe("cannot-check");
    expect(checked.lines).toHaveLength(1);
    expect(checked.lines[0]).toMatch(message);
  });
});
