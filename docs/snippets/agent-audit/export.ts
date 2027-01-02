import { readFile, writeFile } from "node:fs/promises";
import { exportSession } from "@tessellog/audit-trail/experimental";
import { createFileEvidenceStore } from "@tessellog/audit-trail/node";
import { createTlogProofMaker } from "@tessellog/client/experimental";
import { createFileFetcher } from "@tessellog/client/node";
import { verifierFromKey } from "@tessellog/core";

const proofs = createTlogProofMaker({
  fetcher: createFileFetcher({ root: "agent-log" }),
  logVerifier: verifierFromKey(await readFile("log.pub", "utf8")),
});
const evidence = await exportSession({
  store: await createFileEvidenceStore({ root: "evidence" }),
  proofs,
  session: "refund-1042",
});
if (!evidence.ok) throw new Error(evidence.error);

await writeFile("refund-1042.evidence.json", evidence.value);
console.log("wrote refund-1042.evidence.json");
