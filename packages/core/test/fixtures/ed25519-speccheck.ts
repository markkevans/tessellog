import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";

const hex = z
  .string()
  .regex(/^[0-9a-f]*$/)
  .transform((encoded) => Uint8Array.from(Buffer.from(encoded, "hex")));

const Cases = z.array(z.object({ message: hex, pub_key: hex, signature: hex }));

export const SPECCHECK_CASES = Cases.parse(
  JSON.parse(readFileSync(new URL("../vectors/ed25519-speccheck/cases.json", import.meta.url), "utf8")),
);

const publicKeyOfCase = (index: number): Uint8Array => {
  const found = SPECCHECK_CASES[index];
  if (found === undefined) {
    throw new Error(`no speccheck case ${index}`);
  }
  return found.pub_key;
};

export const SMALL_ORDER_KEY = publicKeyOfCase(0);
export const NON_CANONICAL_SMALL_ORDER_KEY = publicKeyOfCase(10);
export const FULL_ORDER_KEY = publicKeyOfCase(6);
export const NON_CANONICAL_R_CASES = SPECCHECK_CASES.map((vector, index) => ({ ...vector, index })).filter(
  ({ index }) => index === 8 || index === 9,
);

export const NON_CANONICAL_MIXED_ORDER_KEY = Uint8Array.from(
  Buffer.from("f0ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f", "hex"),
);

export const ALGORITHM_ED25519 = 0x01;
export const ALGORITHM_COSIGNATURE_V1 = 0x04;

export const vkeyFor = ({
  name,
  algorithm,
  publicKey,
}: {
  readonly name: string;
  readonly algorithm: number;
  readonly publicKey: Uint8Array;
}): string => {
  const material = Buffer.concat([Uint8Array.of(algorithm), publicKey]);
  const keyId = createHash("sha256").update(`${name}\n`).update(material).digest().subarray(0, 4).toString("hex");
  return `${name}+${keyId}+${material.toString("base64")}`;
};
