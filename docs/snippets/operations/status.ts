import type { Appender } from "@tessellog/appender";

export const healthProblems = (appender: Appender, checkpointInterval: number): readonly string[] => {
  const { unpublishedEntries, lastPublishedAt, lastFailure } = appender.status();
  const publishedSince = (at: number) => lastPublishedAt !== undefined && lastPublishedAt >= at;
  const waiting =
    unpublishedEntries > 0n && !publishedSince(Date.now() - 5 * checkpointInterval)
      ? [`${unpublishedEntries} entries are waiting to be published`]
      : [];
  const failing =
    lastFailure !== undefined && !publishedSince(lastFailure.at) ? [`background work is failing: ${lastFailure.message}`] : [];
  return [...waiting, ...failing];
};
