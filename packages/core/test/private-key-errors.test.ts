import { describe, expect, it } from "vitest";
import { parseCosignerKey, parseSignerKey } from "../src/index.js";
import { PETER_SKEY } from "./fixtures/keys.js";

const keyMaterial = PETER_SKEY.split("+").at(-1) ?? "";

const damaged: readonly (readonly [string, string])[] = [
  ["with a trailing newline", `${PETER_SKEY}\n`],
  ["with its last character cut off", PETER_SKEY.slice(0, -1)],
  ["with a space inside it", PETER_SKEY.replace("+A", "+ A")],
];

describe("errors about a private key never repeat it", () => {
  it.each(damaged)("a log key %s", (_, skey) => {
    const parsed = parseSignerKey(skey);
    expect(parsed).toEqual({ ok: false, error: "malformed signer key" });
    expect(JSON.stringify(parsed)).not.toContain(keyMaterial.slice(0, 8));
  });

  it.each(damaged)("a witness key %s", (_, skey) => {
    const parsed = parseCosignerKey(skey);
    expect(parsed).toEqual({ ok: false, error: "malformed signer key" });
    expect(JSON.stringify(parsed)).not.toContain(keyMaterial.slice(0, 8));
  });
});
