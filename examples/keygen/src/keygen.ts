import { writeFile } from "node:fs/promises";
import { cosignatureVerifierKeyFrom, generateCosignerKey, generateNoteKey, type Result } from "@tessellog/core";

export type KeyFiles = {
  readonly signerKeyFile: string;
  readonly verifierKeyFile: string;
  readonly verifierKey: string;
  readonly cosignatureVerifierKey: string;
};

const PRIVATE = 0o600;
const PUBLIC = 0o644;

const valueOf = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

export const writeKeyFiles = async ({
  name,
  out,
  mldsa = false,
}: {
  readonly name: string;
  readonly out: string;
  readonly mldsa?: boolean;
}): Promise<KeyFiles> => {
  const { signerKey, verifierKey } = valueOf(
    mldsa ? generateCosignerKey({ name, algorithm: "ml-dsa-44" }) : generateNoteKey({ name }),
  );
  const signerKeyFile = `${out}.key`;
  const verifierKeyFile = `${out}.pub`;
  await writeFile(signerKeyFile, `${signerKey}\n`, { flag: "wx", mode: PRIVATE });
  await writeFile(verifierKeyFile, `${verifierKey}\n`, { flag: "wx", mode: PUBLIC });
  return {
    signerKeyFile,
    verifierKeyFile,
    verifierKey,
    cosignatureVerifierKey: mldsa ? verifierKey : valueOf(cosignatureVerifierKeyFrom(verifierKey)),
  };
};
