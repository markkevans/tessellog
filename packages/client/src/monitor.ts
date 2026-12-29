import type { Checkpoint, Result } from "@tessellog/core";
import type { LogClient } from "./log-client.js";
import type { StreamedEntry } from "./streaming.js";
import { compareWithTrusted, createMemoryCheckpointStore, saveTrusted, type CheckpointStore } from "./trust.js";

export type Poll =
  | { readonly checkpoint: Checkpoint; readonly newEntries: bigint; readonly stale: false }
  | { readonly checkpoint: Checkpoint; readonly newEntries: 0n; readonly stale: true; readonly served: Checkpoint };

export type Monitor = {
  readonly poll: () => Promise<Result<Poll>>;
};

export type MonitorOptions = {
  readonly client: LogClient;
  readonly trustStore?: CheckpointStore;
  readonly onEntry: (entry: StreamedEntry) => Promise<void>;
};

const reportEntries = async (
  client: LogClient,
  checkpoint: Checkpoint,
  from: bigint,
  onEntry: (entry: StreamedEntry) => Promise<void>,
): Promise<Result<void>> => {
  for await (const streamed of client.entries({ checkpoint, from })) {
    if (!streamed.ok) {
      return streamed;
    }
    await onEntry(streamed.value);
  }
  return { ok: true, value: undefined };
};

export const createMonitor = ({
  client,
  trustStore = createMemoryCheckpointStore(),
  onEntry,
}: MonitorOptions): Monitor => ({
  poll: async () => {
    const latest = await client.latestCheckpoint();
    if (!latest.ok) {
      return latest;
    }
    const { checkpoint } = latest.value;
    const compared = await compareWithTrusted(trustStore, checkpoint, client.checkConsistency);
    if (!compared.ok) {
      return compared;
    }
    if (compared.value.stale) {
      return { ok: true, value: { checkpoint: compared.value.trusted, newEntries: 0n, stale: true, served: checkpoint } };
    }
    const { trusted, loaded } = compared.value;
    const from = trusted?.size ?? 0n;
    const reported = await reportEntries(client, checkpoint, from, onEntry);
    if (!reported.ok) {
      return reported;
    }
    const saved = await saveTrusted(trustStore, latest.value, loaded);
    if (!saved.ok) {
      return saved;
    }
    return saved.value
      ? { ok: true, value: { checkpoint, newEntries: checkpoint.size - from, stale: false } }
      : { ok: false, error: "the trusted checkpoint changed while polling: is another monitor using the same trust store?" };
  },
});
