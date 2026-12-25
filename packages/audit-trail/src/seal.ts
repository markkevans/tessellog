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
import { AuditEventSchema, type AuditEvent } from "./event.js";
import type { z } from "zod";

export const DOMAIN = "tessellog/audit-trail/v1";
const DOMAIN_BYTES = new TextEncoder().encode(`${DOMAIN}\0`);
const SALT_BYTES = 16;

export type SealedEvent = {
  readonly record: string;
  readonly salt: string;
  readonly attestation: string;
  readonly commitment: Uint8Array;
};

export type OpenedEvent = {
  readonly event: AuditEvent;
  readonly commitment: Uint8Array;
};

const describeIssues = (error: z.ZodError): string => error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`).join("; ");

export const commitmentTo = (record: string, salt: Uint8Array): Uint8Array =>
  sha256(concatBytes(DOMAIN_BYTES, salt, new TextEncoder().encode(record)));

const attestationText = (commitment: Uint8Array): string => `${DOMAIN}\n${encodeBase64(commitment)}\n`;

export const sealEvent = async ({
  event,
  signer,
  salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES)),
}: {
  readonly event: AuditEvent;
  readonly signer: NoteSigner;
  readonly salt?: Uint8Array;
}): Promise<SealedEvent> => {
  if (signer.name !== event.actor) {
    throw new RangeError(`${signer.name} cannot seal an event for ${event.actor}`);
  }
  const parsed = AuditEventSchema.safeParse(event);
  if (!parsed.success) {
    throw new RangeError(`invalid audit event: ${describeIssues(parsed.error)}`);
  }
  const record = canonicalJson(parsed.data);
  const commitment = commitmentTo(record, salt);
  const attestation = await signNote({ text: attestationText(commitment), signers: [signer] });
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

const readEvent = (record: string): Result<AuditEvent> => {
  const json = parseJson(record);
  if (!json.ok) {
    return json;
  }
  const event = AuditEventSchema.safeParse(json.value);
  if (!event.success) {
    return { ok: false, error: `record is not an audit event: ${describeIssues(event.error)}` };
  }
  return canonicalJson(event.data) === record ? { ok: true, value: event.data } : { ok: false, error: "record is not canonical JSON" };
};

export const openSealedEvent = async ({
  sealed,
  verifiers,
}: {
  readonly sealed: Pick<SealedEvent, "record" | "salt" | "attestation">;
  readonly verifiers: readonly NoteVerifier[];
}): Promise<Result<OpenedEvent>> => {
  const event = readEvent(sealed.record);
  if (!event.ok) {
    return event;
  }
  const salt = decodeBase64(sealed.salt);
  if (salt === undefined || salt.length !== SALT_BYTES) {
    return { ok: false, error: `salt must be ${SALT_BYTES} bytes of canonical base64` };
  }
  const { actor } = event.value;
  const actorVerifiers = verifiers.filter(({ name }) => name === actor);
  if (actorVerifiers.length === 0) {
    return { ok: false, error: `no verifier key for ${actor}` };
  }
  const opened = await openNote({ message: new TextEncoder().encode(sealed.attestation), verifiers: actorVerifiers });
  if (!opened.ok) {
    return { ok: false, error: `attestation is not signed by ${actor}: ${opened.error}` };
  }
  const commitment = commitmentTo(sealed.record, salt);
  return opened.value.text === attestationText(commitment)
    ? { ok: true, value: { event: event.value, commitment } }
    : { ok: false, error: `${actor} did not attest this record` };
};
