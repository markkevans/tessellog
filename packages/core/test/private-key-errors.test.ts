import { describe, expect, it } from "vitest";
import { parseCosignerKey, parseSignerKey } from "../src/index.js";
import { PETER_SKEY } from "./fixtures/keys.js";

const damaged: readonly (readonly [string, string])[] = [
  ["with a trailing newline", `${PETER_SKEY}\n`],
  ["with its last character cut off", PETER_SKEY.slice(0, -1)],
  ["with a space inside it", PETER_SKEY.replace("+A", "+ A")],
];

describe("errors about a private key never repeat it", () => {
  it.each(damaged)("a log key %s", (_, skey) => {
    expect(parseSignerKey(skey)).toEqual({ ok: false, error: "malformed signer key" });
  });

  it.each(damaged)("a witness key %s", (_, skey) => {
    expect(parseCosignerKey(skey)).toEqual({ ok: false, error: "malformed signer key" });
  });
});
