import { generateNoteKey, parseSignerKey, parseVerifierKey, toHex, type NoteSigner, type NoteVerifier } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { openSealedEvent, sealEvent, type AgentEvent, type SealedEvent } from "../src/index.js";

const PYTHON_COMMITMENT = "c5f8c76cabcf068c5fb187b4bd1ecb8a992d89a410046fd1788dc6e62169e403";
const FIXED_SALT = Uint8Array.from({ length: 16 }, (_, i) => i);

const agentKeys = (name: string, seedByte: number): { readonly signer: NoteSigner; readonly verifier: NoteVerifier } => {
  const keys = generateNoteKey({ name, seed: new Uint8Array(32).fill(seedByte) });
  if (!keys.ok) throw new Error(keys.error);
  const signer = parseSignerKey(keys.value.signerKey);
  const verifier = parseVerifierKey(keys.value.verifierKey);
  if (!signer.ok || !verifier.ok) throw new Error("agent keys did not parse");
  return { signer: signer.value, verifier: verifier.value };
};

const agent = agentKeys("support-agent", 1);

const anEvent = (overrides?: Partial<AgentEvent>): AgentEvent => ({
  agent: "support-agent",
  session: "s-1",
  sequence: 0,
  time: "2026-12-22T10:00:00.000Z",
  kind: "prompt",
  content: { text: "Where is my refund?" },
  ...overrides,
});

const sealed = (event: AgentEvent = anEvent()): Promise<SealedEvent> =>
  sealEvent({ event, agentSigner: agent.signer, salt: FIXED_SALT });

const opened = (evidence: SealedEvent, verifiers: readonly NoteVerifier[] = [agent.verifier]) =>
  openSealedEvent({ sealed: evidence, agentVerifiers: verifiers });

describe("sealing an agent event", () => {
  it("commits to the canonical record with the domain and the salt, as Python's hashlib computes", async () => {
    expect(toHex((await sealed()).commitment)).toBe(PYTHON_COMMITMENT);
  });

  it("keeps the canonical record and the salt for whoever holds the evidence", async () => {
    const evidence = await sealed();
    expect(evidence.record).toBe(
      '{"agent":"support-agent","content":{"text":"Where is my refund?"},"kind":"prompt","sequence":0,"session":"s-1","time":"2026-12-22T10:00:00.000Z"}',
    );
    expect(evidence.salt).toBe("AAECAwQFBgcICQoLDA0ODw==");
  });

  it("gives the same event a different commitment under a fresh salt", async () => {
    const first = await sealEvent({ event: anEvent(), agentSigner: agent.signer });
    const second = await sealEvent({ event: anEvent(), agentSigner: agent.signer });
    expect(toHex(first.commitment)).not.toBe(toHex(second.commitment));
  });

  it("refuses to seal an event for another agent", async () => {
    await expect(sealEvent({ event: anEvent({ agent: "billing-agent" }), agentSigner: agent.signer })).rejects.toThrow(
      new RangeError("support-agent cannot seal an event for billing-agent"),
    );
  });
});

it("refuses to seal for an agent whose name is not a key name", async () => {
  const misnamed: NoteSigner = { ...agent.signer, name: "support agent" };
  await expect(
    sealEvent({ event: anEvent({ agent: "support agent" }), agentSigner: misnamed }),
  ).rejects.toThrow(new RangeError("invalid signer name support agent"));
});

describe("opening sealed evidence", () => {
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
      (evidence) => replacing(evidence, '{"agent":"support-agent",', '{ "agent":"support-agent",'),
      "record is not canonical JSON",
    ],
    ["a record that is not JSON", (evidence) => ({ ...evidence, record: "{" }), "record is not JSON"],
    [
      "a record that is not an agent event",
      (evidence) => replacing(evidence, '"kind":"prompt"', '"kind":"rumour"'),
      "record is not an agent event: kind: Invalid option: expected one of \"prompt\"|\"model_response\"|\"tool_call\"|\"tool_result\"|\"decision\"|\"human_approval\"",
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

  it("refuses an attestation signed by another key under the agent's name", async () => {
    const impostor = agentKeys("support-agent", 2);
    const forged = await sealEvent({ event: anEvent(), agentSigner: impostor.signer, salt: FIXED_SALT });
    expect(await opened(forged)).toEqual({
      ok: false,
      error: "attestation is not signed by support-agent: note has no verifiable signatures",
    });
  });

  it("refuses an event from an agent it has no key for", async () => {
    expect(await opened(await sealed(), [agentKeys("billing-agent", 3).verifier])).toEqual({
      ok: false,
      error: "no verifier key for agent support-agent",
    });
  });
});
