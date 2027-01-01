import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decodeBase64, fromHex, toHex } from "../src/index.js";
import { equalBytes } from "../src/internal.js";

describe("comparing bytes", () => {
  it("finds equal bytes equal", () => {
    expect(equalBytes(Uint8Array.of(1, 2, 3), Uint8Array.of(1, 2, 3))).toBe(true);
  });

  it("finds two empty arrays equal", () => {
    expect(equalBytes(new Uint8Array(), new Uint8Array())).toBe(true);
  });

  it("refuses bytes that differ in one byte", () => {
    expect(equalBytes(Uint8Array.of(1, 2, 3), Uint8Array.of(1, 2, 4))).toBe(false);
  });

  it("refuses a prefix", () => {
    expect(equalBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 2, 3))).toBe(false);
  });
});

describe("decoding hex", () => {
  it("decodes what Node decodes", () => {
    const bytes = randomBytes(32);
    const hex = bytes.toString("hex");
    expect(fromHex(hex)).toEqual({ ok: true, value: new Uint8Array(bytes) });
  });

  it("undoes toHex", () => {
    const bytes = Uint8Array.of(0x00, 0x0f, 0xa0, 0xff);
    expect(fromHex(toHex(bytes))).toEqual({ ok: true, value: bytes });
  });

  it("decodes the empty string", () => {
    expect(fromHex("")).toEqual({ ok: true, value: new Uint8Array() });
  });

  it.each(["abc", "zz", "AB", "0x00", " 00", "00\n"])("refuses %j", (hex) => {
    expect(fromHex(hex)).toEqual({ ok: false, error: "not lowercase hex" });
  });
});

describe("decoding base64", () => {
  it("decodes canonical base64", () => {
    expect(decodeBase64("AAEC")).toEqual({ ok: true, value: Uint8Array.of(0, 1, 2) });
  });

  it.each([
    ["padding bits that aren't zero", "AAF="],
    ["missing padding", "AAE"],
    ["a trailing newline", "AAEC\n"],
    ["a character outside the alphabet", "AA-C"],
  ])("refuses %s", (_, text) => {
    expect(decodeBase64(text)).toEqual({ ok: false, error: "not canonical base64" });
  });
});
