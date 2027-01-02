import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAppender, type Appender } from "@tessellog/appender";
import {
  createAuditRecorder,
  createMemoryEvidenceStore,
  createObjectEvidenceStore,
  type EvidenceObjects,
  type EvidenceStore,
} from "@tessellog/audit-trail";
import { createFileEvidenceStore } from "@tessellog/audit-trail/node";
import { generateNoteKey, signerFromKey, verifierFromKey } from "@tessellog/core";
import { createMemoryObjectStore } from "@tessellog/driver-object-store";
import { openPosixDriver } from "@tessellog/driver-posix";
import { z } from "zod";
import { SIGNER_KEY } from "./log.js";

export const ACTOR = "format-1-agent";
export const CLOSED_SESSION = "closed-session";
export const OPEN_SESSION = "open-session";
export const SESSIONS = [CLOSED_SESSION, OPEN_SESSION] as const;
export const OBJECTS_PREFIX = "evidence/";

const actorKeys = generateNoteKey({ name: ACTOR, seed: new Uint8Array(32).fill(19) });
if (!actorKeys.ok) throw new Error(actorKeys.error);
export const actorSigner = signerFromKey(actorKeys.value.signerKey);
export const actorVerifier = verifierFromKey(actorKeys.value.verifierKey);

export const fixedClock = (): (() => Date) => {
  let tick = 0;
  return () => new Date(Date.UTC(2027, 0, 2, 9, 0, tick++));
};

const recorderFor = (appender: Pick<Appender, "add">, store: EvidenceStore, clock: () => Date) =>
  createAuditRecorder({ appender, store, signer: actorSigner, clock });

const interruptedEvent = async (clock: () => Date) => {
  const scratch = createMemoryEvidenceStore();
  const session = await recorderFor({ add: async () => ({ index: 0n, isDup: false }) }, scratch, clock).startSession(OPEN_SESSION);
  await session.record("prompt", { text: "Where is order 2048?" });
  await session.record("tool_call", { tool: "lookup_order", input: { orderId: "2048" } });
  await session.record("tool_result", { tool: "lookup_order", output: { status: "in transit" } });
  const event = (await scratch.read(OPEN_SESSION))?.[2];
  if (event === undefined) throw new Error("the scratch recorder kept no third event");
  const { index: _, ...pending } = event;
  return pending;
};

const recordSessions = async (appender: Appender, store: EvidenceStore): Promise<void> => {
  const clock = fixedClock();
  const recorder = recorderFor(appender, store, clock);
  const closed = await recorder.startSession(CLOSED_SESSION);
  await closed.record("prompt", { text: "Order 1042 arrived broken. Can I get a refund?" });
  await closed.record("decision", { action: "refund", amount: 49.99 });
  await closed.close();
  const open = await recorder.startSession(OPEN_SESSION);
  await open.record("prompt", { text: "Where is order 2048?" });
  const { index } = await open.record("tool_call", { tool: "lookup_order", input: { orderId: "2048" } });
  await appender.awaitPublication(index);
  await store.savePending(OPEN_SESSION, await interruptedEvent(clock));
};

export const copyEvidence = async (from: EvidenceStore, to: EvidenceStore): Promise<void> => {
  await Promise.all(
    SESSIONS.map(async (session) => {
      const events = (await from.read(session)) ?? [];
      await Promise.all(events.map((event) => to.save(session, event)));
      const pending = await from.readPending(session);
      await (pending === undefined ? Promise.resolve() : to.savePending(session, pending));
    }),
  );
};

const ObjectsDump = z.record(z.string(), z.string());

export const dumpObjects = async (objects: EvidenceObjects): Promise<Record<string, string>> => {
  const keys = await objects.list("");
  const entries = await Promise.all(
    keys.map(async (key) => {
      const data = await objects.get(key);
      if (data === undefined) throw new Error(`${key} disappeared while being dumped`);
      return [key, new TextDecoder().decode(data)] as const;
    }),
  );
  return Object.fromEntries(entries);
};

export const loadObjects = async (dump: unknown): Promise<EvidenceObjects> => {
  const objects = createMemoryObjectStore();
  await Promise.all(Object.entries(ObjectsDump.parse(dump)).map(([key, text]) => objects.put(key, new TextEncoder().encode(text))));
  return objects;
};

export const objectsHolding = async (from: EvidenceStore): Promise<EvidenceObjects> => {
  const objects = createMemoryObjectStore();
  await copyEvidence(from, await createObjectEvidenceStore({ objects, prefix: OBJECTS_PREFIX }));
  return objects;
};

export const writeEvidenceStores = async (directory: string): Promise<void> => {
  const driver = await openPosixDriver({ root: join(directory, "log") });
  const appender = createAppender({ driver, signer: signerFromKey(SIGNER_KEY), batching: { writeAtSize: 1 }, checkpointInterval: 10 });
  const files = await createFileEvidenceStore({ root: join(directory, "files") });
  try {
    await recordSessions(appender, files);
  } finally {
    await appender.shutdown();
    await driver.close();
  }
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "objects.json"), `${JSON.stringify(await dumpObjects(await objectsHolding(files)), null, 2)}\n`);
};
