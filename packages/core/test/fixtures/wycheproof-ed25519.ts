import { readFileSync } from "node:fs";
import { z } from "zod";

const hex = z
  .string()
  .regex(/^[0-9a-f]{64}$/)
  .transform((encoded) => Uint8Array.from(Buffer.from(encoded, "hex")));

const Vectors = z.object({
  testGroups: z.array(
    z.object({
      publicKey: z.object({ pk: hex }),
      tests: z.array(
        z.object({
          tcId: z.number(),
          flags: z.array(z.string()),
          msg: z.string().regex(/^[0-9a-f]*$/),
          sig: z.string().regex(/^[0-9a-f]*$/),
          result: z.enum(["valid", "invalid", "acceptable"]),
        }),
      ),
    }),
  ),
});

const { testGroups } = Vectors.parse(
  JSON.parse(readFileSync(new URL("../vectors/wycheproof-ed25519/ed25519_test.json", import.meta.url), "utf8")),
);

const keysFlagged = (flag: string): readonly { readonly tcIds: string; readonly publicKey: Uint8Array }[] =>
  testGroups
    .filter(({ tests }) => tests.some(({ flags }) => flags.includes(flag)))
    .map(({ publicKey, tests }) => ({ tcIds: tests.map(({ tcId }) => tcId).join(","), publicKey: publicKey.pk }));

export const MIXED_ORDER_KEYS = keysFlagged("MixedOrderPublicKey");
export const SMALL_ORDER_KEYS = keysFlagged("SmallOrderPublicKey");
export const VALID_KEYS = keysFlagged("Valid").filter(({ publicKey }) =>
  [...MIXED_ORDER_KEYS, ...SMALL_ORDER_KEYS].every((flagged) => Buffer.compare(flagged.publicKey, publicKey) !== 0),
);

export const SIGNATURES_UNDER_ACCEPTED_KEYS = VALID_KEYS.flatMap(({ publicKey }) =>
  testGroups
    .filter((group) => Buffer.compare(group.publicKey.pk, publicKey) === 0)
    .flatMap(({ tests }) => tests)
    .filter(({ result }) => result !== "acceptable")
    .map(({ tcId, msg, sig, result }) => ({
      tcId,
      publicKey,
      message: Uint8Array.from(Buffer.from(msg, "hex")),
      signature: Uint8Array.from(Buffer.from(sig, "hex")),
      valid: result === "valid",
    })),
);

const TorsionedR = z.object({ publicKey: hex, message: z.string().regex(/^[0-9a-f]*$/), signature: z.string().regex(/^[0-9a-f]{128}$/) });

export const TORSIONED_R = (() => {
  const parsed = TorsionedR.parse(
    JSON.parse(readFileSync(new URL("../vectors/ed25519-torsioned-r/vector.json", import.meta.url), "utf8")),
  );
  return {
    publicKey: parsed.publicKey,
    message: Uint8Array.from(Buffer.from(parsed.message, "hex")),
    signature: Uint8Array.from(Buffer.from(parsed.signature, "hex")),
  };
})();
