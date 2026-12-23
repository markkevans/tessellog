import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { leafHash, toHex } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { logKeys, succeeded, tessellog, withFolder } from "./run.js";

const UNMET_POLICY = "witness X1 x1.example/w+404eb6e7+BI7UVG0PQqXiEvOtLy09HbMUsqo7VtvTPnfoEgtBSviu\nquorum X1\n";

const loggedFolder = async (cwd: string): Promise<void> => {
  await logKeys(cwd);
  await Promise.all(["a", "b", "c"].map((text) => writeFile(join(cwd, `${text}.txt`), `release ${text}`)));
  succeeded(
    await tessellog(["append", "--storage-dir", "my-log", "--private-key", "log.key", "a.txt", "b.txt", "c.txt"], { cwd }),
  );
};

const makeProof = (cwd: string, extra: readonly string[] = []) =>
  tessellog(["proof", "make", "--dir", "my-log", "--log-key", "log.pub", "--index", "1", "--out", "b.proof", ...extra], {
    cwd,
  });

const verifyProof = (cwd: string, extra: readonly string[]) =>
  tessellog(["proof", "verify", "b.proof", "--log-key", "log.pub", ...extra], { cwd });

describe("offline proofs (experimental)", () => {
  it("makes a proof that verifies with no network, and exits 0", () =>
    withFolder(async (cwd) => {
      await loggedFolder(cwd);
      succeeded(await makeProof(cwd));
      const ran = await verifyProof(cwd, ["--entry", "b.txt"]);
      expect(ran.code).toBe(0);
      expect(ran.out).toEqual(["verified: entry 1 is in example.com/log at size 3"]);
    }));

  it("writes the proof to standard output when given no --out", () =>
    withFolder(async (cwd) => {
      await loggedFolder(cwd);
      succeeded(await makeProof(cwd));
      const ran = succeeded(
        await tessellog(["proof", "make", "--dir", "my-log", "--log-key", "log.pub", "--index", "1"], { cwd }),
      );
      expect(ran.stdout).toEqual(new Uint8Array(await readFile(join(cwd, "b.proof"))));
    }));

  it("accepts the entry's leaf hash instead of the entry", () =>
    withFolder(async (cwd) => {
      await loggedFolder(cwd);
      succeeded(await makeProof(cwd));
      const hash = toHex(leafHash(new TextEncoder().encode("release b")));
      expect((await verifyProof(cwd, ["--leaf-hash", hash])).code).toBe(0);
    }));

  it("exits 1 for an entry the proof wasn't made for", () =>
    withFolder(async (cwd) => {
      await loggedFolder(cwd);
      succeeded(await makeProof(cwd));
      const ran = await verifyProof(cwd, ["--entry", "a.txt"]);
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toMatch(/^failed: /);
    }));

  it("exits 1 when the log's name isn't the one it was told to expect", () =>
    withFolder(async (cwd) => {
      await loggedFolder(cwd);
      succeeded(await makeProof(cwd));
      const ran = await verifyProof(cwd, ["--entry", "b.txt", "--origin", "example.com/other"]);
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toBe("failed: checkpoint origin example.com/log does not match example.com/other");
    }));

  it("exits 2 when the countersignatures don't meet the witness policy", () =>
    withFolder(async (cwd) => {
      await loggedFolder(cwd);
      succeeded(await makeProof(cwd));
      await writeFile(join(cwd, "unmet.policy"), UNMET_POLICY);
      const ran = await verifyProof(cwd, ["--entry", "b.txt", "--policy", "unmet.policy"]);
      expect(ran.code).toBe(2);
      expect(ran.err[0]).toMatch(/^incomplete: /);
    }));

  it("exits 1 when it can't make a proof for an entry that isn't in the log yet", () =>
    withFolder(async (cwd) => {
      await loggedFolder(cwd);
      const ran = await tessellog(["proof", "make", "--dir", "my-log", "--log-key", "log.pub", "--index", "9"], { cwd });
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toBe("cannot make a proof: index 9 is outside a checkpoint of size 3");
    }));

  it("refuses to make a proof from a log whose checkpoint doesn't meet the witness policy", () =>
    withFolder(async (cwd) => {
      await loggedFolder(cwd);
      await writeFile(join(cwd, "unmet.policy"), UNMET_POLICY);
      const ran = await makeProof(cwd, ["--policy", "unmet.policy"]);
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toMatch(/^cannot make a proof: checkpoint does not satisfy the witness policy/);
    }));

  it("adds extra data to a proof", () =>
    withFolder(async (cwd) => {
      await loggedFolder(cwd);
      await writeFile(join(cwd, "extra.txt"), "a note for the verifier");
      succeeded(await makeProof(cwd, ["--extra-file", "extra.txt"]));
      expect(await readFile(join(cwd, "b.proof"), "utf8")).toContain(
        Buffer.from("a note for the verifier").toString("base64"),
      );
    }));

  it.each([
    ["both an entry and a leaf hash", ["--entry", "b.txt", "--leaf-hash", "00".repeat(32)], "cannot verify: give either an entry or a leaf hash, not both"],
    ["a leaf hash that isn't 64 hex digits", ["--leaf-hash", "abc"], "cannot verify: a leaf hash must be 64 hex digits"],
    ["neither an entry nor a leaf hash", [], "cannot verify: give either an entry or a leaf hash"],
  ])("exits 3 for %s", (_, extra, message) =>
    withFolder(async (cwd) => {
      await loggedFolder(cwd);
      succeeded(await makeProof(cwd));
      const ran = await verifyProof(cwd, extra);
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toBe(message);
    }));

  it.each([
    ["make without a log", ["proof", "make", "--log-key", "log.pub", "--index", "1"]],
    ["make without an index", ["proof", "make", "--dir", "my-log", "--log-key", "log.pub"]],
    ["verify without a proof file", ["proof", "verify", "--log-key", "log.pub", "--entry", "b.txt"]],
    ["verify without a key", ["proof", "verify", "b.proof", "--entry", "b.txt"]],
    ["an unknown action", ["proof", "frobnicate"]],
  ])("explains its usage for %s", (_, args) =>
    withFolder(async (cwd) => {
      const ran = await tessellog(args, { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^usage: tessellog proof /);
    }));
});
