import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes } from "@noble/hashes/utils.js";
import {
  decodeBase64,
  encodeBase64,
  openNote,
  signNote,
  type NoteSigner,
  type NoteVerifier,
  type Result,
} from "@tessellog/core";
import { canonicalJson } from "./canonical-json.js";
import { AgentEventSchema, type AgentEvent } from "./event.js";

export const DOMAIN = "tessellog.example/agent-audit/v1";
const DOMAIN_BYTES = new TextEncoder().encode(`${DOMAIN}\0`);
const SALT_BYTES = 16;

export type SealedEvent = {
  readonly record: string;
  readonly salt: string;
  readonly attestation: string;
  readonly commitment: Uint8Array;
};

export type OpenedEvent = {
  readonly event: AgentEvent;
  readonly commitment: Uint8Array;
};

export const commitmentTo = (record: string, salt: Uint8Array): Uint8Array =>
  sha256(concatBytes(DOMAIN_BYTES, salt, new TextEncoder().encode(record)));

const attestationText = (commitment: Uint8Array): string => `${DOMAIN}\n${encodeBase64(commitment)}\n`;

export const sealEvent = async ({
  event,
  agentSigner,
  salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES)),
}: {
  readonly event: AgentEvent;
  readonly agentSigner: NoteSigner;
  readonly salt?: Uint8Array;
}): Promise<SealedEvent> => {
  if (agentSigner.name !== event.agent) {
    throw new RangeError(`${agentSigner.name} cannot seal an event for ${event.agent}`);
  }
  const record = canonicalJson(AgentEventSchema.parse(event));
  const commitment = commitmentTo(record, salt);
  const attestation = await signNote({ text: attestationText(commitment), signers: [agentSigner] });
  if (!attestation.ok) {
    throw new RangeError(attestation.error);
  }
  return { record, salt: encodeBase64(salt), attestation: attestation.value, commitment };
};

const parseJson = (text: string): Result<unknown> => {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, error: "record is not JSON" };
  }
};

const readEvent = (record: string): Result<AgentEvent> => {
  const json = parseJson(record);
  if (!json.ok) {
    return json;
  }
  const event = AgentEventSchema.safeParse(json.value);
  if (!event.success) {
    const issues = event.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`);
    return { ok: false, error: `record is not an agent event: ${issues.join("; ")}` };
  }
  return canonicalJson(event.data) === record ? { ok: true, value: event.data } : { ok: false, error: "record is not canonical JSON" };
};

export const openSealedEvent = async ({
  sealed,
  agentVerifiers,
}: {
  readonly sealed: Pick<SealedEvent, "record" | "salt" | "attestation">;
  readonly agentVerifiers: readonly NoteVerifier[];
}): Promise<Result<OpenedEvent>> => {
  const event = readEvent(sealed.record);
  if (!event.ok) {
    return event;
  }
  const salt = decodeBase64(sealed.salt);
  if (salt === undefined || salt.length !== SALT_BYTES) {
    return { ok: false, error: `salt must be ${SALT_BYTES} bytes of canonical base64` };
  }
  const { agent } = event.value;
  const verifier = agentVerifiers.find(({ name }) => name === agent);
  if (verifier === undefined) {
    return { ok: false, error: `no verifier key for agent ${agent}` };
  }
  const opened = await openNote({ message: new TextEncoder().encode(sealed.attestation), verifiers: [verifier] });
  if (!opened.ok) {
    return { ok: false, error: `attestation is not signed by ${agent}: ${opened.error}` };
  }
  const commitment = commitmentTo(sealed.record, salt);
  return opened.value.text === attestationText(commitment)
    ? { ok: true, value: { event: event.value, commitment } }
    : { ok: false, error: `${agent} did not attest this record` };
};
