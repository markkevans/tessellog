export type { PeerOptions } from "./peer-request.js";
export { createMemoryWitnessStore, type WitnessedCheckpoint, type WitnessStore } from "./store.js";
export { createWitness, type Witness, type WitnessedLog, type WitnessOptions } from "./witness.js";
export {
  createWitnessClient,
  type CheckpointSubmission,
  type WitnessClient,
} from "./witness-client.js";
