import { createMemoryMirrorStore, createMirror } from "@tessellog/witness/experimental";
import { fail, logVerifier, ORIGIN, witnessCosigner } from "./fixtures.js";

export const fuzz = async (data: Buffer): Promise<void> => {
  const mirror = createMirror({ cosigners: [witnessCosigner], logs: [{ origin: ORIGIN, verifiers: [logVerifier] }], store: createMemoryMirrorStore() });
  const [first = 0] = data;
  const endpoint = first % 2 === 0 ? "add-checkpoint" : "add-entries";
  const response = await mirror.handle(new Request(`https://mirror.example/${endpoint}`, { method: "POST", body: Uint8Array.from(data.subarray(1)) }));
  if (response.status >= 500) {
    fail(`the mirror answered ${response.status} to a request body`);
  }
};
