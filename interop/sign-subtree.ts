import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { consistencyProof, formatCheckpoint, leafHash, parseSignerKey, rootHash, signNote } from "@tessellog/core";
import { parseSubtreeVerifierKey, subtreeConsistencyProof } from "@tessellog/core/experimental";
import { createWitnessClient } from "@tessellog/witness";
import { createSubtreeSigningClient } from "@tessellog/witness/experimental";

const fail = (message: string): never => {
  console.error(`sign-subtree: ${message}`);
  process.exit(1);
};

const { values } = parseArgs({
  options: {
    "witness-url": { type: "string" },
    "log-key": { type: "string" },
    "witness-vkey": { type: "string" },
    size: { type: "string" },
    start: { type: "string" },
    end: { type: "string" },
  },
});

const url = values["witness-url"] ?? fail("--witness-url is required");
const logSigner = parseSignerKey((await readFile(values["log-key"] ?? fail("--log-key is required"), "utf8")).trim());
const verifier = parseSubtreeVerifierKey(values["witness-vkey"] ?? fail("--witness-vkey is required"));
const size = Number(values.size ?? fail("--size is required"));
const start = BigInt(values.start ?? fail("--start is required"));
const end = BigInt(values.end ?? fail("--end is required"));

const signer = logSigner.ok ? logSigner.value : fail(logSigner.error);
const witnessVerifier = verifier.ok ? verifier.value : fail(verifier.error);
const leafHashes = Array.from({ length: size }, (_, i) => leafHash(new TextEncoder().encode(`leaf ${i}`)));
const text = formatCheckpoint({ origin: signer.name, size: BigInt(size), rootHash: rootHash(leafHashes), extensions: [] });
const signed = await signNote({ text, signers: [signer] });
const checkpoint = signed.ok ? signed.value : fail(signed.error);

const client = createWitnessClient({ url, verifier: witnessVerifier });
const cosigned = await client.addCheckpoint({ checkpoint, size: BigInt(size), proof: async (oldSize) => consistencyProof({ leafHashes, oldSize }) });
const lines = cosigned.ok ? cosigned.value : fail(`add-checkpoint: ${cosigned.error}`);
const subtree = await createSubtreeSigningClient({ url, verifier: witnessVerifier }).signSubtree({
  start,
  end,
  hash: rootHash(leafHashes.slice(Number(start), Number(end))),
  proof: subtreeConsistencyProof({ leafHashes, start, end }),
  checkpoint: `${text}\n${lines}`,
});
if (!subtree.ok) {
  fail(`sign-subtree: ${subtree.error}`);
}
console.log(`tessellog's client got a subtree cosignature for [${start}, ${end}) from ${url} and verified it`);
