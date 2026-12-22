import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXIT_CODES, publishFiles, runVerifyCommand } from "../src/index.js";
import { LOG_URL, logKeys, maintainer, withReleaseLog, type ReleaseLog } from "./fixtures/project.js";

const UNUSED_WITNESS_VKEY = "x1.example/w+404eb6e7+BI7UVG0PQqXiEvOtLy09HbMUsqo7VtvTPnfoEgtBSviu";

const withDirectory = async (test: (dir: string) => Promise<void>): Promise<void> => {
  const dir = await mkdtemp(join(tmpdir(), "tessellog-release-"));
  try {
    await test(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

const release = async (log: ReleaseLog, dir: string) => {
  const tarball = join(dir, "widget-1.2.0.tar.gz");
  await writeFile(tarball, "the widget source");
  const written = await publishFiles({
    files: [tarball],
    project: "example.com/widget",
    version: "1.2.0",
    out: dir,
    publisher: maintainer.signer,
    logUrl: LOG_URL,
    client: log.client,
    fetch: log.fetch,
  });
  if (!written.ok) throw new Error(written.error);
  return { tarball, ...written.value };
};

const verifyInputs = async (paths: { readonly tarball: string; readonly manifest: string; readonly proof: string }) => ({
  artifactName: "widget-1.2.0.tar.gz",
  artifact: new Uint8Array(await readFile(paths.tarball)),
  manifest: await readFile(paths.manifest, "utf8"),
  proof: new Uint8Array(await readFile(paths.proof)),
  publisherKey: maintainer.verifierKey,
  logKey: logKeys.verifierKey,
});

describe("publishing release files", () => {
  it("writes the signed manifest and its tlog proof beside the release", () =>
    withReleaseLog((log) =>
      withDirectory(async (dir) => {
        const written = await release(log, dir);
        expect(written).toEqual({
          tarball: join(dir, "widget-1.2.0.tar.gz"),
          manifest: join(dir, "widget-1.2.0.manifest"),
          proof: join(dir, "widget-1.2.0.tlog-proof"),
          index: 0n,
        });
        expect(await readFile(written.manifest, "utf8")).toContain("widget-1.2.0.tar.gz\n\n— example.com/widget/releases ");
      }),
    ));

  it("reports a release the log would not take", () =>
    withReleaseLog((log) =>
      withDirectory(async (dir) => {
        const tarball = join(dir, "widget-1.2.0.tar.gz");
        await writeFile(tarball, "the widget source");
        const refusing: typeof fetch = async () => new Response("pushback\n", { status: 503 });
        expect(
          await publishFiles({
            files: [tarball],
            project: "example.com/widget",
            version: "1.2.0",
            out: dir,
            publisher: maintainer.signer,
            logUrl: LOG_URL,
            client: log.client,
            fetch: refusing,
          }),
        ).toEqual({ ok: false, error: "the log refused the release: 503 pushback" });
      }),
    ));
});

describe("the verify command", () => {
  it("exits 0 for the released file", () =>
    withReleaseLog((log) =>
      withDirectory(async (dir) => {
        const outcome = await runVerifyCommand(await verifyInputs(await release(log, dir)));
        expect(outcome).toEqual({
          exitCode: EXIT_CODES.verified,
          line: "verified: widget-1.2.0.tar.gz is example.com/widget 1.2.0, signed by example.com/widget/releases and logged at index 0 of releases.example",
        });
      }),
    ));

  it("exits 1 for a tampered file", () =>
    withReleaseLog((log) =>
      withDirectory(async (dir) => {
        const inputs = await verifyInputs(await release(log, dir));
        expect(await runVerifyCommand({ ...inputs, artifact: new TextEncoder().encode("backdoored") })).toEqual({
          exitCode: EXIT_CODES.failed,
          line: "failed: widget-1.2.0.tar.gz does not match the manifest",
        });
      }),
    ));

  it("exits 2 when the witness policy is not met", () =>
    withReleaseLog((log) =>
      withDirectory(async (dir) => {
        const inputs = await verifyInputs(await release(log, dir));
        const outcome = await runVerifyCommand({ ...inputs, policy: `witness X1 ${UNUSED_WITNESS_VKEY}\nquorum X1\n` });
        expect(outcome.exitCode).toBe(EXIT_CODES.incomplete);
      }),
    ));

  it("checks the origin it is given", () =>
    withReleaseLog((log) =>
      withDirectory(async (dir) => {
        const inputs = await verifyInputs(await release(log, dir));
        expect((await runVerifyCommand({ ...inputs, origin: "releases.example" })).exitCode).toBe(EXIT_CODES.verified);
      }),
    ));

  it.each([
    ["an invalid publisher key", { publisherKey: "nope" }, "cannot verify: invalid publisher key: malformed key nope"],
    ["an invalid log key", { logKey: "nope" }, "cannot verify: invalid log key: malformed key nope"],
    ["an invalid policy", { policy: "quorum nobody\n" }, 'cannot verify: invalid policy: quorum refers to undefined name "nobody"'],
  ])("exits 3 for %s", async (_, overrides, line) => {
    const inputs = {
      artifactName: "widget-1.2.0.tar.gz",
      artifact: new Uint8Array(),
      manifest: "",
      proof: new Uint8Array(),
      publisherKey: maintainer.verifierKey,
      logKey: logKeys.verifierKey,
    };
    expect(await runVerifyCommand({ ...inputs, ...overrides })).toEqual({ exitCode: EXIT_CODES.couldNotRun, line });
  });
});
