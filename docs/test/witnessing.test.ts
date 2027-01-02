import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateCosignerKey, signNote, signerFromKey } from "@tessellog/core";
import { describe, expect, it, vi } from "vitest";
import { startSnippet } from "./fixtures/scripts.js";
import { logKeys, ORIGIN } from "./fixtures/served-log.js";

const EMPTY_ROOT = "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=";

const cosignerKey = (name: string, algorithm: "ed25519" | "ml-dsa-44"): string => {
  const keys = generateCosignerKey({ name, algorithm });
  if (!keys.ok) throw new Error(keys.error);
  return keys.value.signerKey;
};

const submission = async (origin: string): Promise<string> => {
  const signed = await signNote({ text: `${origin}\n0\n${EMPTY_ROOT}\n`, signers: [signerFromKey(logKeys(origin).signerKey)] });
  if (!signed.ok) throw new Error(signed.error);
  return `old 0\n\n${signed.value}`;
};

const addCheckpoint = async (url: string, origin: string) => {
  const response = await fetch(new URL("add-checkpoint", url), { method: "POST", body: await submission(origin) });
  return { status: response.status, body: await response.text() };
};

const serving = (path: string, env: Record<string, string>, test: (folder: string) => Promise<void>) => async () => {
  const folder = await mkdtemp(join(tmpdir(), "docs-witnessing-"));
  const started = startSnippet(path, { cwd: folder, env });
  try {
    await test(folder);
  } catch (error) {
    throw new Error(`${String(error)}\n${started.output()}`, { cause: error });
  } finally {
    await started.stop();
    await rm(folder, { recursive: true, force: true });
  }
};

const waitForServer = (url: string): Promise<unknown> =>
  vi.waitFor(() => fetch(url), { timeout: 20_000, interval: 100 });

describe.each([
  { role: "witness", path: "witnessing/witness.ts", url: "http://127.0.0.1:2025/", key: "WITNESS_PRIVATE_KEY", algorithm: "ed25519" },
  { role: "mirror", path: "witnessing/mirror.ts", url: "http://127.0.0.1:2026/", key: "MIRROR_PRIVATE_KEY", algorithm: "ml-dsa-44" },
] as const)("the witnessing guide's $role", ({ path, url, key, algorithm }) => {
  it(
    "serves on its port and knows only example.com/my-log, under the key the guide gives",
    serving(path, { [key]: cosignerKey("witness.example.com", algorithm) }, async () => {
      await waitForServer(url);
      expect(await addCheckpoint(url, "example.org/other-log")).toEqual({ status: 404, body: "unknown log example.org/other-log" });
      expect(await addCheckpoint(url, ORIGIN)).toEqual({ status: 403, body: "note has no verifiable signatures" });
    }),
    30_000,
  );
});
