import type { Appender } from "@tessellog/appender";

export const healthProblems = (appender: Appender, checkpointInterval: number): readonly string[] => {
  const { unpublishedEntries, lastPublishedAt, lastFailure, healthy } = appender.status();
  const stuck = unpublishedEntries > 0n && (lastPublishedAt ?? 0) < Date.now() - 5 * checkpointInterval;
  return [
    ...(stuck ? [`${unpublishedEntries} entries are waiting to be published`] : []),
    ...(healthy ? [] : [`background work is failing: ${lastFailure?.message ?? ""}`]),
  ];
};
