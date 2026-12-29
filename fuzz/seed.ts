import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { bundle, CHECKPOINT_TEXT, LOG_VERIFIER_KEY, signedCheckpoint, tlogProof, WITNESS_VERIFIER_KEY } from "./targets/fixtures.js";

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

const signed = text(await signedCheckpoint());
const proof = await tlogProof();
const policy = text(`witness W ${WITNESS_VERIFIER_KEY} https://w.example/\nquorum W\n`);

const SEEDS: Readonly<Record<string, readonly Uint8Array[]>> = {
  checkpoint: [text(CHECKPOINT_TEXT)],
  bundle: [bundle()],
  "tlog-proof": [proof],
  "verify-tlog-proof": [proof],
  base64: [text("AAEC"), text("aGVsbG8=")],
  policy: [policy],
  keys: [text(LOG_VERIFIER_KEY), text(WITNESS_VERIFIER_KEY)],
  note: [signed],
  "tile-leaves": [new Uint8Array(16)],
  evidence: [text('{"version":1,"session":"s","events":[]}')],
  witness: [Uint8Array.from([...text("old 0\n\n"), ...signed])],
  mirror: [Uint8Array.from([0, ...text("old 0\n\n"), ...signed])],
};

await Promise.all(
  Object.entries(SEEDS).map(async ([target, seeds]) => {
    const folder = join(import.meta.dirname, "corpus", target);
    await mkdir(folder, { recursive: true });
    await Promise.all(seeds.map((seed, i) => writeFile(join(folder, `seed-${i}`), seed)));
  }),
);
