export { LeaseLostError, sameContent } from "@tessellog/appender";
export type { Coordinator, Lease, ObjectStore } from "@tessellog/appender";
export { createLeasedDriver, createObjectStoreDriver, type EntriesPath, type LeasedDriver } from "./driver.js";
export { createMemoryCoordinator, createMemoryObjectStore } from "./memory.js";
export { decodeEntries, encodeEntries, readStoredBatch, storeBatchPayload, type StoredBatch } from "./entry-framing.js";
