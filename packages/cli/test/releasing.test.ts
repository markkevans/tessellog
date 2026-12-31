import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { runCli } from "../src/index.js";
import { logKeys, started, succeeded, tessellog, UNMET_POLICY, withFolder, type Running } from "./run.js";

const TARBALL = "the widget 1.2.0 source";

const prepareRelease = async (cwd: string): Promise<void> => {
  await logKeys(cwd, "releases.example.com");
  succeeded(await tessellog(["keygen", "--name", "example.com/widget/releases", "--out", "release"], { cwd }));
  await mkdir(join(cwd, "dist"));
  await writeFile(join(cwd, "dist", "widget-1.2.0.tar.gz"), TARBALL);
};

const withReleaseLog = (test: (cwd: string, log: Running) => Promise<void>): Promise<void> =>
  withFolder(async (cwd) => {
    await prepareRelease(cwd);
    const log = await started(
      ["serve", "--storage-dir", "log-dir", "--private-key", "log.key", "--checkpoint-interval-ms", "50", "--port", "0"],
      { cwd },
    );
    try {
      await test(cwd, log);
    } finally {
      await log.stop();
    }
  });

const publishArgs = (url: string, version = "1.2.0", file = "dist/widget-1.2.0.tar.gz"): readonly string[] => [
  "release",
  "publish",
  file,
  "--project",
  "example.com/widget",
  "--version",
  version,
  "--url",
  url,
  "--log-key",
  "log.pub",
  "--signer-key",
  "release.key",
];

const publish = (cwd: string, url: string, extra: readonly string[] = ["--out", "dist"], version?: string, file?: string) =>
  tessellog([...publishArgs(url, version, file), ...extra], { cwd });

const verifyArgs = [
  "release",
  "verify",
  "dist/widget-1.2.0.tar.gz",
  "--manifest",
  "dist/widget-1.2.0.manifest",
  "--proof",
  "dist/widget-1.2.0.tlog-proof",
  "--publisher-key",
  "release.pub",
  "--log-key",
  "log.pub",
  "--project",
  "example.com/widget",
];

const verify = (cwd: string, extra: readonly string[] = []) => tessellog([...verifyArgs, ...extra], { cwd });

const watchArgs = (url: string): readonly string[] => [
  "release",
  "watch",
  "--url",
  url,
  "--log-key",
  "log.pub",
  "--publisher-key",
  "release.pub",
  "--published",
  "dist",
];

const watchOnce = (cwd: string, url: string, extra: readonly string[] = []) =>
  tessellog([...watchArgs(url), "--once", ...extra], { cwd });

const publishStolen = async (cwd: string, url: string, version: string): Promise<void> => {
  await mkdir(join(cwd, "stolen"), { recursive: true });
  await writeFile(join(cwd, "stolen", `widget-${version}.tar.gz`), "backdoored");
  succeeded(await publish(cwd, url, ["--out", "stolen"], version, `stolen/widget-${version}.tar.gz`));
};

const withServer = async (
  answer: (request: IncomingMessage, response: ServerResponse) => void,
  test: (url: string) => Promise<void>,
): Promise<void> => {
  const server = createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  try {
    await test(`http://127.0.0.1:${port}/`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
};

const withRefusingLog = (test: (url: string) => Promise<void>): Promise<void> =>
  withServer((_, response) => response.writeHead(503).end("pushback\n"), test);

const withLogTimingOut = (logUrl: string, test: (url: string) => Promise<void>): Promise<void> =>
  withServer((request, response) => {
    if (request.method === "POST") {
      response.writeHead(202).end("7\n");
      return;
    }
    fetch(`${new URL(logUrl).origin}/${(request.url ?? "/").slice(1)}`)
      .then(async (upstream) => response.writeHead(upstream.status).end(Buffer.from(await upstream.arrayBuffer())))
      .catch(() => response.writeHead(502).end());
  }, test);

describe("publishing a release from the command line", () => {
  it("logs a signed manifest of the files, and writes it and its proof beside them", () =>
    withReleaseLog(async (cwd, log) => {
      const ran = succeeded(await publish(cwd, log.url));
      expect(ran.out).toEqual(["logged at index 0: dist/widget-1.2.0.manifest and dist/widget-1.2.0.tlog-proof"]);
      const manifest = await readFile(join(cwd, "dist", "widget-1.2.0.manifest"), "utf8");
      const digest = createHash("sha256").update(TARBALL).digest("hex");
      expect(manifest).toMatch(
        new RegExp(
          `^tessellog/release/v1\nproject example\\.com/widget\nversion 1\\.2\\.0\nartifact ${digest} ${TARBALL.length} widget-1\\.2\\.0\\.tar\\.gz\n\n— example\\.com/widget/releases `,
        ),
      );
    }));

  it("writes into the current folder when given no --out", () =>
    withReleaseLog(async (cwd, log) => {
      const ran = succeeded(await publish(cwd, log.url, []));
      expect(ran.out).toEqual(["logged at index 0: widget-1.2.0.manifest and widget-1.2.0.tlog-proof"]);
    }));

  it("exits 1 when the log refuses the release", () =>
    withFolder(async (cwd) => {
      await prepareRelease(cwd);
      await withRefusingLog(async (url) => {
        const ran = await publish(cwd, url);
        expect(ran.code).toBe(1);
        expect(ran.err).toEqual(["cannot publish: the log refused the release: 503 pushback"]);
      });
    }));

  it("exits 2 when the log times out before publishing the release", () =>
    withReleaseLog(async (cwd, log) => {
      await vi.waitFor(async () => expect((await fetch(new URL("checkpoint", log.url))).status).toBe(200));
      await withLogTimingOut(log.url, async (url) => {
        const ran = await publish(cwd, url);
        expect(ran.code).toBe(2);
        expect(ran.err).toEqual(["cannot publish yet: the log has not yet published the release at index 7"]);
      });
    }));

  it("exits 3 for a project name a manifest can't hold", () =>
    withReleaseLog(async (cwd, log) => {
      const args = publishArgs(log.url).map((arg) => (arg === "example.com/widget" ? "example widget" : arg));
      const ran = await tessellog(args, { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err).toEqual(['cannot run: invalid project "example widget"']);
    }));

  it.each(["--project", "--version", "--url", "--log-key", "--signer-key"])("needs %s", (option) =>
    withFolder(async (cwd) => {
      const args = publishArgs("http://127.0.0.1:1/");
      const at = args.indexOf(option);
      const ran = await tessellog([...args.slice(0, at), ...args.slice(at + 2)], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^usage: tessellog release /);
    }));

  it("needs at least one file", () =>
    withFolder(async (cwd) => {
      const ran = await tessellog(publishArgs("http://127.0.0.1:1/").filter((arg) => !arg.startsWith("dist/")), { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^usage: tessellog release /);
    }));
});

describe("verifying a download from the command line", () => {
  it("exits 0 for the file that was released", () =>
    withReleaseLog(async (cwd, log) => {
      succeeded(await publish(cwd, log.url));
      const ran = await verify(cwd);
      expect(ran.code).toBe(0);
      expect(ran.out).toEqual([
        "verified: widget-1.2.0.tar.gz is example.com/widget 1.2.0, signed by example.com/widget/releases and logged at index 0 of releases.example.com",
      ]);
    }));

  it("exits 1 for a file that was changed after release", () =>
    withReleaseLog(async (cwd, log) => {
      succeeded(await publish(cwd, log.url));
      await writeFile(join(cwd, "dist", "widget-1.2.0.tar.gz"), "backdoored");
      const ran = await verify(cwd);
      expect(ran.code).toBe(1);
      expect(ran.err).toEqual(["failed: widget-1.2.0.tar.gz does not match the manifest"]);
    }));

  it("exits 2 when the witness policy isn't met", () =>
    withReleaseLog(async (cwd, log) => {
      succeeded(await publish(cwd, log.url));
      await writeFile(join(cwd, "unmet.policy"), UNMET_POLICY);
      const ran = await verify(cwd, ["--policy", "unmet.policy"]);
      expect(ran.code).toBe(2);
      expect(ran.err[0]).toMatch(/^incomplete: checkpoint does not satisfy the witness policy/);
    }));

  it("checks the log's name when given one", () =>
    withReleaseLog(async (cwd, log) => {
      succeeded(await publish(cwd, log.url));
      expect((await verify(cwd, ["--origin", "releases.example.com"])).code).toBe(0);
      expect((await verify(cwd, ["--origin", "releases.example.org"])).code).toBe(1);
    }));

  it("exits 1 for a release published under another project", () =>
    withReleaseLog(async (cwd, log) => {
      succeeded(await publish(cwd, log.url));
      const at = verifyArgs.indexOf("--project");
      const ran = await tessellog([...verifyArgs.slice(0, at + 1), "example.com/gadget", ...verifyArgs.slice(at + 2)], { cwd });
      expect([ran.code, ran.err]).toEqual([1, ["failed: the manifest is for example.com/widget, not example.com/gadget"]]);
    }));

  it.each(["--manifest", "--proof", "--publisher-key", "--log-key", "--project"])("needs %s", (option) =>
    withFolder(async (cwd) => {
      const at = verifyArgs.indexOf(option);
      const ran = await tessellog([...verifyArgs.slice(0, at), ...verifyArgs.slice(at + 2)], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^usage: tessellog release /);
    }));

  it("needs the file to check", () =>
    withFolder(async (cwd) => {
      const ran = await tessellog(verifyArgs.filter((arg) => arg !== "dist/widget-1.2.0.tar.gz"), { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^usage: tessellog release /);
    }));
});

describe("watching for releases you didn't make", () => {
  it("exits 0 when every release signed with your key is one you published", () =>
    withReleaseLog(async (cwd, log) => {
      succeeded(await publish(cwd, log.url));
      await writeFile(join(cwd, "dist", "notes.txt"), "not a manifest");
      const ran = await watchOnce(cwd, log.url);
      expect(ran.code).toBe(0);
      expect(ran.out).toEqual(["checked releases.example.com up to size 1: no releases you didn't publish"]);
    }));

  it("raises an alert, and exits 1, for a release signed with your key that you didn't publish", () =>
    withReleaseLog(async (cwd, log) => {
      succeeded(await publish(cwd, log.url));
      await publishStolen(cwd, log.url, "1.2.1");
      const ran = await watchOnce(cwd, log.url);
      expect(ran.code).toBe(1);
      expect(ran.err).toEqual([
        "ALERT: example.com/widget 1.2.1 (log index 1) is signed with your release key, but you did not publish it",
      ]);
    }));

  it("reports only new releases when it remembers where it got to", () =>
    withReleaseLog(async (cwd, log) => {
      await publishStolen(cwd, log.url, "1.2.1");
      await mkdir(join(cwd, "dist"), { recursive: true });
      expect((await watchOnce(cwd, log.url, ["--state", "watch.state"])).code).toBe(1);
      await publishStolen(cwd, log.url, "1.2.2");
      const ran = await watchOnce(cwd, log.url, ["--state", "watch.state"]);
      expect(ran.err).toEqual([
        "ALERT: example.com/widget 1.2.2 (log index 1) is signed with your release key, but you did not publish it",
      ]);
    }));

  it("reads a log from a folder too", () =>
    withReleaseLog(async (cwd, log) => {
      succeeded(await publish(cwd, log.url));
      const args = watchArgs(log.url).map((arg) => (arg === "--url" ? "--dir" : arg === log.url ? "log-dir" : arg));
      const ran = await tessellog([...args, "--once"], { cwd });
      expect(ran.code).toBe(0);
    }));

  it("raises the alarm, and exits 1, when the log can't be checked", () =>
    withReleaseLog(async (cwd, log) => {
      await writeFile(join(cwd, "unmet.policy"), UNMET_POLICY);
      succeeded(await publish(cwd, log.url));
      const ran = await watchOnce(cwd, log.url, ["--policy", "unmet.policy"]);
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toMatch(/^ALARM: checkpoint does not satisfy the witness policy/);
    }));

  it("keeps watching until it finds a release you didn't make", () =>
    withReleaseLog(async (cwd, log) => {
      succeeded(await publish(cwd, log.url));
      const out: string[] = [];
      const err: string[] = [];
      const finished = runCli({
        args: [...watchArgs(log.url), "--interval-ms", "10"],
        cwd,
        out: (line) => out.push(line),
        err: (line) => err.push(line),
        write: () => undefined,
        signal: new AbortController().signal,
      });
      await vi.waitFor(() => expect(out.length).toBeGreaterThan(0));
      await publishStolen(cwd, log.url, "1.2.1");
      expect(await finished).toBe(1);
      expect(err).toEqual([
        "ALERT: example.com/widget 1.2.1 (log index 1) is signed with your release key, but you did not publish it",
      ]);
    }));

  it("stops, and exits 0, when asked", () =>
    withReleaseLog(async (cwd, log) => {
      succeeded(await publish(cwd, log.url));
      const controller = new AbortController();
      const out: string[] = [];
      const finished = runCli({
        args: [...watchArgs(log.url), "--interval-ms", "60000"],
        cwd,
        out: (line) => out.push(line),
        err: () => undefined,
        write: () => undefined,
        signal: controller.signal,
      });
      await vi.waitFor(() => expect(out).toHaveLength(1));
      controller.abort();
      expect(await finished).toBe(0);
    }));

  it.each(["--log-key", "--publisher-key", "--published"])("needs %s", (option) =>
    withFolder(async (cwd) => {
      const args = watchArgs("http://127.0.0.1:1/");
      const at = args.indexOf(option);
      const ran = await tessellog([...args.slice(0, at), ...args.slice(at + 2)], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^usage: tessellog release /);
    }));

  it("needs exactly one of --url and --dir", () =>
    withFolder(async (cwd) => {
      const ran = await tessellog([...watchArgs("http://127.0.0.1:1/"), "--dir", "log-dir"], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^usage: tessellog release /);
    }));
});

describe("the release command", () => {
  it("needs an action", () =>
    withFolder(async (cwd) => {
      const ran = await tessellog(["release", "sign"], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^usage: tessellog release publish /);
    }));
});
