import { describe, expect, it } from "vitest";
import { signerFromKey, verifierFromKey } from "../src/index.js";
import { PETER_SKEY, PETER_VKEY } from "./fixtures/keys.js";

const message = new TextEncoder().encode("a message to sign\n");

describe("loading keys from configuration", () => {
  it("loads a key pair read from files, ignoring the surrounding whitespace", async () => {
    const signer = signerFromKey(`${PETER_SKEY}\n`);
    const verifier = verifierFromKey(`  ${PETER_VKEY}\r\n`);
    expect(await verifier.verify(message, await signer.sign(message))).toBe(true);
    expect([signer.name, signer.keyId, verifier.name, verifier.keyId]).toEqual([
      "PeterNeumann",
      0xc74f20a3,
      "PeterNeumann",
      0xc74f20a3,
    ]);
  });

  it("throws for a signer key it cannot use, without repeating the key", () => {
    expect(() => signerFromKey("PRIVATE+KEY+PeterNeumann+c74f20a3+AYEK!")).toThrow(
      new RangeError("invalid signer key: malformed signer key"),
    );
  });

  it("throws for a verifier key it cannot use", () => {
    expect(() => verifierFromKey("nope")).toThrow(new RangeError("invalid verifier key: malformed key nope"));
  });
});
