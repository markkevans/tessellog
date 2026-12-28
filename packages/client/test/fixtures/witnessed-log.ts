import { parseCosignerKey, parsePolicy, type Policy, type Result } from "@tessellog/core";
import { createMemoryWitnessStore, createWitness } from "@tessellog/witness";
import { LOG_KEY_NAME, logVerifier, WITNESS_COSIGNER_VKEY, WITNESS_SKEY } from "./keys.js";
import { entriesFor, servedLog } from "./served-log.js";

export const W1_URL = "https://w1.example/submit";

export const required = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

export const policy = (text: string): Policy => required(parsePolicy(text));

export const witnessedByW1 = () => {
  const witness = createWitness({
    cosigners: [required(parseCosignerKey(WITNESS_SKEY))],
    logs: [{ origin: LOG_KEY_NAME, verifiers: [logVerifier()] }],
    store: createMemoryWitnessStore(),
  });
  return servedLog(entriesFor(5), {
    witnessing: {
      policy: policy(`witness W1 ${WITNESS_COSIGNER_VKEY} ${W1_URL}\nquorum W1`),
      fetch: async (input, init) => witness.handle(new Request(input, init)),
    },
  });
};
