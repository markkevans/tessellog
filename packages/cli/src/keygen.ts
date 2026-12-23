import { writeFile } from "node:fs/promises";
import { cosignatureVerifierKeyFrom, generateCosignerKey, generateNoteKey, type Result } from "@tessellog/core";
import { parse, usageError, type Command } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";

const PRIVATE = 0o600;
const PUBLIC = 0o644;

const valueOf = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

export const keygen: Command = {
  name: "keygen",
  summary: "make a key pair for a log or a witness",
  usage: `usage: tessellog keygen --name NAME --out PREFIX [--mldsa]

Writes PREFIX.key, the private key (readable by you alone, and never
overwritten), and PREFIX.pub, the public verifier key. For a log, NAME is
the log's name (its origin), such as example.com/my-log.

  --mldsa   make an ML-DSA-44 witness key, designed to resist future quantum
            computers, instead of an Ed25519 key`,
  run: async (args, context) => {
    const { values } = parse(args, {
      name: { type: "string" },
      out: { type: "string" },
      mldsa: { type: "boolean", default: false },
    });
    if (values.name === undefined || values.out === undefined) {
      return usageError(keygen, context);
    }
    const { signerKey, verifierKey } = valueOf(
      values.mldsa
        ? generateCosignerKey({ name: values.name, algorithm: "ml-dsa-44" })
        : generateNoteKey({ name: values.name }),
    );
    const out = context.path(values.out);
    await writeFile(`${out}.key`, `${signerKey}\n`, { flag: "wx", mode: PRIVATE });
    await writeFile(`${out}.pub`, `${verifierKey}\n`, { flag: "wx", mode: PUBLIC });
    const asWitness = values.mldsa ? verifierKey : valueOf(cosignatureVerifierKeyFrom(verifierKey));
    context.out(`private key:   ${out}.key (keep it secret)`);
    context.out(`verifier key:  ${verifierKey}`);
    context.out(`as a witness:  ${asWitness}`);
    context.out(`               (use this key in a policy's "witness" line)`);
    return EXIT_CODES.ok;
  },
};
