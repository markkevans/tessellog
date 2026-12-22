import type { LogClient, StreamedEntry } from "@tessellog/client";
import { openNote, type Checkpoint, type NoteVerifier, type Result } from "@tessellog/core";
import { createMonitor } from "@tessellog/example-monitor";
import { parseManifest } from "./manifest.js";

export type ReleaseAlert = {
  readonly index: bigint;
  readonly version: string;
  readonly message: string;
};

export type WatchedPoll = {
  readonly checkpoint: Checkpoint;
  readonly newEntries: bigint;
  readonly alerts: readonly ReleaseAlert[];
};

export type ReleaseWatcher = {
  readonly poll: () => Promise<Result<WatchedPoll>>;
  readonly trusted: () => Checkpoint | undefined;
};

export const createReleaseWatcher = ({
  client,
  publisher,
  project,
  wasPublished,
  trusted,
}: {
  readonly client: LogClient;
  readonly publisher: NoteVerifier;
  readonly project: string;
  readonly wasPublished: (signedManifest: string) => boolean;
  readonly trusted?: Checkpoint;
}): ReleaseWatcher => {
  let alerts: readonly ReleaseAlert[] = [];

  const inspect = async ({ index, entry }: StreamedEntry): Promise<void> => {
    const signed = await openNote({ message: entry, verifiers: [publisher] });
    const release = signed.ok ? parseManifest(signed.value.text) : undefined;
    if (release === undefined || !release.ok || release.value.project !== project) {
      return;
    }
    if (!wasPublished(new TextDecoder().decode(entry))) {
      const { version } = release.value;
      alerts = [
        ...alerts,
        {
          index,
          version,
          message: `${project} ${version} (log index ${index}) is signed with your release key, but you did not publish it`,
        },
      ];
    }
  };

  const monitor = createMonitor({ client, onEntry: inspect, ...(trusted === undefined ? {} : { trusted }) });

  return {
    poll: async () => {
      alerts = [];
      const polled = await monitor.poll();
      return polled.ok ? { ok: true, value: { ...polled.value, alerts } } : polled;
    },
    trusted: monitor.trusted,
  };
};
