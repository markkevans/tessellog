import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAppender } from "@tessellog/appender";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import {
  generateCosignerKey,
  generateNoteKey,
  parseCosignerKey,
  parsePolicy,
  parseSignerKey,
  parseVerifierKey,
  signNote,
  type Policy,
  type Result,
} from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";
import { createLogHandler } from "@tessellog/http";
import { serveNode } from "@tessellog/http/node";
import { createMemoryWitnessStore, createWitness } from "@tessellog/witness";
import { publishFiles } from "./commands.js";
import { describeArtifact, formatManifest } from "./manifest.js";
import { publishRelease } from "./publish.js";
import { verifyDownload, type DownloadVerdict } from "./verify-download.js";
import { createReleaseWatcher } from "./watch.js";

export type DemoInstall = { readonly scenario: string; readonly verdict: DownloadVerdict };

export type DemoResult = {
  readonly installs: readonly DemoInstall[];
  readonly alerts: readonly string[];
};

const LOG_ORIGIN = "releases.example";
const PROJECT = "example.com/widget";
const HOST = "127.0.0.1";

const valueOf = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const policyOf = (text: string): Policy => valueOf(parsePolicy(text));

export const runDemo = async ({
  root,
  origin = LOG_ORIGIN,
  print = () => undefined,
}: {
  readonly root: string;
  readonly origin?: string;
  readonly print?: (line: string) => void;
}): Promise<DemoResult> => {
  const logKeys = valueOf(generateNoteKey({ name: origin }));
  const releaseKeys = valueOf(generateNoteKey({ name: `${PROJECT}/releases` }));
  const witnessKeys = valueOf(generateCosignerKey({ name: "witness.example", algorithm: "ml-dsa-44" }));
  const otherWitnessKeys = valueOf(generateCosignerKey({ name: "witness.example.org", algorithm: "ml-dsa-44" }));
  const logVerifier = valueOf(parseVerifierKey(logKeys.verifierKey));
  const publisherVerifier = valueOf(parseVerifierKey(releaseKeys.verifierKey));
  const releaseSigner = valueOf(parseSignerKey(releaseKeys.signerKey));

  const witness = await serveNode({
    handler: createWitness({
      cosigners: [valueOf(parseCosignerKey(witnessKeys.signerKey))],
      logs: [{ origin, verifiers: [logVerifier] }],
      store: createMemoryWitnessStore(),
    }).handle,
    port: 0,
    host: HOST,
    onError: console.error,
  });
  const policyText = `witness W1 ${witnessKeys.verifierKey} ${witness.url}\nquorum W1\n`;
  const witnessPolicy = policyOf(policyText);
  print(`post-quantum (ML-DSA-44) witness listening at ${witness.url}`);

  const driver = await openPosixDriver({ root: join(root, "log") });
  const appender = createAppender({
    driver,
    signer: valueOf(parseSignerKey(logKeys.signerKey)),
    checkpointInterval: 50,
    witnessing: { policy: witnessPolicy },
  });
  const log = await serveNode({ handler: createLogHandler({ appender }), port: 0, host: HOST, onError: console.error });
  print(`release log ${origin} served at ${log.url}`);

  try {
    const client = createLogClient({
      fetcher: createHttpFetcher({ baseUrl: log.url }),
      origin,
      logVerifier,
      witnessPolicy,
    });
    const downloads = join(root, "downloads");
    await mkdir(downloads, { recursive: true });
    const tarball = join(downloads, "widget-1.2.0.tar.gz");
    const binary = join(downloads, "widget-1.2.0-linux-amd64");
    await writeFile(tarball, "the widget 1.2.0 source code");
    await writeFile(binary, "the widget 1.2.0 linux binary");
    const published = valueOf(
      await publishFiles({
        files: [tarball, binary],
        project: PROJECT,
        version: "1.2.0",
        out: downloads,
        publisher: releaseSigner,
        logUrl: log.url,
        client,
        fetch: globalThis.fetch,
      }),
    );
    await writeFile(join(root, "log.pub"), `${logKeys.verifierKey}\n`);
    await writeFile(join(root, "releases.pub"), `${releaseKeys.verifierKey}\n`);
    await writeFile(join(root, "witnesses.policy"), `witness W1 ${witnessKeys.verifierKey}\nquorum W1\n`);
    print(`maintainer published ${PROJECT} 1.2.0: ${published.manifest} and ${published.proof}`);
    print(
      `verify it yourself: pnpm --filter @tessellog/example-release-transparency release-transparency verify ${tarball} ` +
        `--manifest ${published.manifest} --proof ${published.proof} --publisher-key "$(cat ${join(root, "releases.pub")})" ` +
        `--log-key "$(cat ${join(root, "log.pub")})" --policy ${join(root, "witnesses.policy")}`,
    );

    const manifest = await readFile(published.manifest, "utf8");
    const proof = new Uint8Array(await readFile(published.proof));
    const install = async (
      scenario: string,
      artifact: { readonly name: string; readonly bytes: Uint8Array },
      overrides: { readonly manifest?: string; readonly policy?: Policy } = {},
    ): Promise<DemoInstall> => {
      const check = await verifyDownload({
        artifact,
        manifest: overrides.manifest ?? manifest,
        proof,
        publisher: publisherVerifier,
        logVerifier,
        witnessPolicy: overrides.policy ?? witnessPolicy,
      });
      print(`installing ${scenario}: ${check.message}`);
      return { scenario, verdict: check.verdict };
    };

    const real = { name: "widget-1.2.0.tar.gz", bytes: new Uint8Array(await readFile(tarball)) };
    const evil = { name: "widget-1.2.1.tar.gz", bytes: new TextEncoder().encode("widget 1.2.1 with a backdoor") };
    const unlogged = await signNote({
      text: formatManifest({ project: PROJECT, version: "1.2.1", artifacts: [describeArtifact(evil.name, evil.bytes)] }),
      signers: [releaseSigner],
    });
    const installs = [
      await install("the real release, as downloaded", real),
      await install("a download altered on a compromised mirror", { ...real, bytes: new TextEncoder().encode("backdoored") }),
      await install("a release signed with a stolen key but kept out of the log", evil, { manifest: valueOf(unlogged) }),
      await install("a policy that also requires a witness who never saw the log", real, {
        policy: policyOf(
          `witness W1 ${witnessKeys.verifierKey}\nwitness W2 ${otherWitnessKeys.verifierKey}\ngroup BOTH all W1 W2\nquorum BOTH\n`,
        ),
      }),
    ];

    valueOf(
      await publishRelease({
        manifest: { project: PROJECT, version: "1.2.1", artifacts: [describeArtifact(evil.name, evil.bytes)] },
        publisher: releaseSigner,
        logUrl: log.url,
        client,
      }),
    );
    print("an attacker with the stolen key logged widget 1.2.1, so installers would accept it");
    const watcher = createReleaseWatcher({
      client,
      publisher: publisherVerifier,
      project: PROJECT,
      wasPublished: (entry) => entry === manifest,
    });
    const polled = valueOf(await watcher.poll());
    polled.alerts.forEach(({ message }) => print(`ALERT to the maintainer: ${message}`));
    return { installs, alerts: polled.alerts.map(({ message }) => message) };
  } finally {
    await log.close();
    await appender.shutdown();
    await driver.close();
    await witness.close();
  }
};
