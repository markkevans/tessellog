import { generateNoteKey, parseSignerKey, parseVerifierKey, toHex, type NoteSigner, type NoteVerifier } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { openSealedEvent, sealEvent, type AuditEvent, type JsonValue, type SealedEvent } from "../src/index.js";

const PYTHON_COMMITMENT = "87c7d603eb1db467ce69edceac424a51354d28f359f2ca69333951b776b5db09";
const FIXED_SALT = Uint8Array.from({ length: 16 }, (_, i) => i);

const actorKeys = (name: string, seedByte: number): { readonly signer: NoteSigner; readonly verifier: NoteVerifier } => {
  const keys = generateNoteKey({ name, seed: new Uint8Array(32).fill(seedByte) });
  if (!keys.ok) throw new Error(keys.error);
  const signer = parseSignerKey(keys.value.signerKey);
  const verifier = parseVerifierKey(keys.value.verifierKey);
  if (!signer.ok || !verifier.ok) throw new Error("keys did not parse");
  return { signer: signer.value, verifier: verifier.value };
};

const agent = actorKeys("support-agent", 1);

const anEvent = (overrides?: Partial<AuditEvent>): AuditEvent => ({
  actor: "support-agent",
  session: "s-1",
  sequence: 0,
  time: "2026-12-22T10:00:00.000Z",
  kind: "prompt",
  content: { text: "Where is my refund?" },
  ...overrides,
});

const sealed = (event: AuditEvent = anEvent()): Promise<SealedEvent> =>
  sealEvent({ event, signer: agent.signer, salt: FIXED_SALT });

const opened = (evidence: SealedEvent, verifiers: readonly NoteVerifier[] = [agent.verifier]) =>
  openSealedEvent({ sealed: evidence, verifiers });

describe("sealing an event", () => {
  it("commits to the canonical record with the domain and the salt, as Python's hashlib computes", async () => {
    expect(toHex((await sealed()).commitment)).toBe(PYTHON_COMMITMENT);
  });

  it("keeps the canonical record and the salt for whoever holds the evidence", async () => {
    const evidence = await sealed();
    expect(evidence.record).toBe(
      '{"actor":"support-agent","content":{"text":"Where is my refund?"},"kind":"prompt","sequence":0,"session":"s-1","time":"2026-12-22T10:00:00.000Z"}',
    );
    expect(evidence.salt).toBe("AAECAwQFBgcICQoLDA0ODw==");
  });

  it("gives the same event a different commitment under a fresh salt", async () => {
    const first = await sealEvent({ event: anEvent(), signer: agent.signer });
    const second = await sealEvent({ event: anEvent(), signer: agent.signer });
    expect(toHex(first.commitment)).not.toBe(toHex(second.commitment));
  });

  it("refuses to seal content with a key named __proto__, which would otherwise be dropped from the record", async () => {
    const content: JsonValue = JSON.parse('{"text":"hi","nested":[{"__proto__":{"admin":true}}]}');
    await expect(sealed(anEvent({ content }))).rejects.toThrow(
      "content.nested.0.__proto__: a key named __proto__ can't be kept",
    );
  });

  it("refuses to seal an event for another actor", async () => {
    await expect(sealEvent({ event: anEvent({ actor: "billing-agent" }), signer: agent.signer })).rejects.toThrow(
      new RangeError("support-agent cannot seal an event for billing-agent"),
    );
  });
});

it("refuses to seal for an actor whose name is not a key name", async () => {
  const misnamed: NoteSigner = { ...agent.signer, name: "support agent" };
  await expect(
    sealEvent({ event: anEvent({ actor: "support agent" }), signer: misnamed }),
  ).rejects.toThrow(new RangeError("invalid signer name support agent"));
});

describe("opening sealed evidence", () => {
  it("opens an event signed with an actor's newer key when the auditor holds both, after a key rotation", async () => {
    const rotated = actorKeys("support-agent", 9);
    const signedWithNewKey = await sealEvent({ event: anEvent(), signer: rotated.signer, salt: FIXED_SALT });
    const result = await opened(signedWithNewKey, [agent.verifier, rotated.verifier]);
    expect(result.ok).toBe(true);
  });

  it("still refuses an event that none of the actor's keys signed", async () => {
    const stranger = actorKeys("support-agent", 13);
    const signedByStranger = await sealEvent({ event: anEvent(), signer: stranger.signer, salt: FIXED_SALT });
    const result = await opened(signedByStranger, [agent.verifier, actorKeys("support-agent", 9).verifier]);
    expect(result.ok === false && result.error).toMatch(/^attestation is not signed by support-agent: /);
  });

  it("accepts any kind of event its owner chooses", async () => {
    const custom = anEvent({ kind: "invoice_approved" });
    expect((await opened(await sealed(custom))).ok).toBe(true);
  });

  it("gives back the event and its commitment", async () => {
    expect(await opened(await sealed())).toEqual({
      ok: true,
      value: { event: anEvent(), commitment: (await sealed()).commitment },
    });
  });

  const replacing = (evidence: SealedEvent, from: string, to: string): SealedEvent => ({
    ...evidence,
    record: evidence.record.replace(from, to),
  });

  it.each<[string, (evidence: SealedEvent) => SealedEvent, string]>([
    [
      "a record whose content was changed",
      (evidence) => replacing(evidence, "Where is my refund?", "Cancel my account"),
      "support-agent did not attest this record",
    ],
    [
      "a record that is not in canonical form",
      (evidence) => replacing(evidence, '{"actor":"support-agent",', '{ "actor":"support-agent",'),
      "record is not canonical JSON",
    ],
    ["a record that is not JSON", (evidence) => ({ ...evidence, record: "{" }), "record is not JSON"],
    [
      "a record whose content has a key named __proto__",
      (evidence) => replacing(evidence, '"content":{', '"content":{"__proto__":{"admin":true},'),
      "record is not an audit event: content.__proto__: a key named __proto__ can't be kept",
    ],
    [
      "a record that is not an audit event",
      (evidence) => replacing(evidence, '"kind":"prompt"', '"kind":""'),
      "record is not an audit event: kind: Too small: expected string to have >=1 characters",
    ],
    ["a salt that is not 16 bytes", (evidence) => ({ ...evidence, salt: "AAEC" }), "salt must be 16 bytes of canonical base64"],
    ["a salt that is not base64", (evidence) => ({ ...evidence, salt: "not base64!" }), "salt must be 16 bytes of canonical base64"],
    [
      "an attestation that is not a signed note",
      (evidence) => ({ ...evidence, attestation: "no signatures here" }),
      "attestation is not signed by support-agent: malformed note",
    ],
  ])("refuses %s", async (_, tamper, error) => {
    expect(await opened(tamper(await sealed()))).toEqual({ ok: false, error });
  });

  it("refuses an attestation signed by another key under the actor's name", async () => {
    const impostor = actorKeys("support-agent", 2);
    const forged = await sealEvent({ event: anEvent(), signer: impostor.signer, salt: FIXED_SALT });
    expect(await opened(forged)).toEqual({
      ok: false,
      error: "attestation is not signed by support-agent: note has no verifiable signatures",
    });
  });

  it("refuses an event from an actor it has no key for", async () => {
    expect(await opened(await sealed(), [actorKeys("billing-agent", 3).verifier])).toEqual({
      ok: false,
      error: "no verifier key for support-agent",
    });
  });
});
