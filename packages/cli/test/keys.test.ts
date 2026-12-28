import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openNote, parseCosignerKey, parseCosignerVerifierKey, signNote, signerFromKey, verifierFromKey } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { succeeded, tessellog, withFolder } from "./run.js";

const message = new TextEncoder().encode("a message\n");
const EMPTY_CHECKPOINT = "example.com/log\n0\n47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=\n";

describe("making keys", () => {
  it("writes a private key only its owner can read, and a matching public key, relative to the folder it runs in", () =>
    withFolder(async (cwd) => {
      const ran = succeeded(await tessellog(["keygen", "--name", "example.com/log", "--out", "log"], { cwd }));
      expect((await stat(join(cwd, "log.key"))).mode & 0o777).toBe(0o600);
      const signer = signerFromKey(await readFile(join(cwd, "log.key"), "utf8"));
      const verifier = verifierFromKey(await readFile(join(cwd, "log.pub"), "utf8"));
      expect(await verifier.verify(message, await signer.sign(message))).toBe(true);
      expect(ran.out.join("\n")).toContain(`verifier key:  ${(await readFile(join(cwd, "log.pub"), "utf8")).trim()}`);
    }));

  it("prints the key a witness is listed by in policies", () =>
    withFolder(async (cwd) => {
      const ran = succeeded(await tessellog(["keygen", "--name", "witness.example", "--out", "w"], { cwd }));
      const line = ran.out.find((text) => text.startsWith("as a witness:"));
      const cosignatureKey = (line ?? "").replace("as a witness:", "").trim();
      const cosigner = parseCosignerKey(await readFile(join(cwd, "w.key"), "utf8").then((text) => text.trim()));
      const verifier = parseCosignerVerifierKey(cosignatureKey);
      if (!cosigner.ok || !verifier.ok) throw new Error("witness keys did not parse");
      const signed = await signNote({ text: EMPTY_CHECKPOINT, signers: [cosigner.value] });
      if (!signed.ok) throw new Error(signed.error);
      expect((await openNote({ message: new TextEncoder().encode(signed.value), verifiers: [verifier.value] })).ok).toBe(true);
    }));

  it("writes an ML-DSA-44 witness key pair whose cosignatures verify", () =>
    withFolder(async (cwd) => {
      succeeded(await tessellog(["keygen", "--name", "witness.example", "--out", "w", "--mldsa"], { cwd }));
      const cosigner = parseCosignerKey((await readFile(join(cwd, "w.key"), "utf8")).trim());
      const verifier = parseCosignerVerifierKey((await readFile(join(cwd, "w.pub"), "utf8")).trim());
      if (!cosigner.ok || !verifier.ok) throw new Error("ML-DSA keys did not parse");
      const signed = await signNote({ text: EMPTY_CHECKPOINT, signers: [cosigner.value] });
      if (!signed.ok) throw new Error(signed.error);
      expect((await openNote({ message: new TextEncoder().encode(signed.value), verifiers: [verifier.value] })).ok).toBe(true);
    }));

  it("never overwrites an existing key", () =>
    withFolder(async (cwd) => {
      await writeFile(join(cwd, "log.key"), "precious\n");
      const ran = await tessellog(["keygen", "--name", "example.com/log", "--out", "log"], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^cannot run: EEXIST/);
      expect(await readFile(join(cwd, "log.key"), "utf8")).toBe("precious\n");
      expect((await readdir(cwd)).sort()).toEqual(["log.key"]);
    }));

  it("refuses a name that can't be a key name", () =>
    withFolder(async (cwd) => {
      const ran = await tessellog(["keygen", "--name", "has space", "--out", "log"], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^cannot run: /);
    }));
});
