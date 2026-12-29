import { createMemoryWitnessStore, createWitness } from "@tessellog/witness";
import { fail, logVerifier, ORIGIN, witnessCosigner } from "./fixtures.js";

export const fuzz = async (data: Buffer): Promise<void> => {
  const witness = createWitness({ cosigners: [witnessCosigner], logs: [{ origin: ORIGIN, verifiers: [logVerifier] }], store: createMemoryWitnessStore() });
  const response = await witness.handle(new Request("https://witness.example/add-checkpoint", { method: "POST", body: Uint8Array.from(data) }));
  if (response.status >= 500) {
    fail(`the witness answered ${response.status} to a request body`);
  }
};
