import type { IntegrationUpdate } from "@tessellog/appender/driver";
import { encodeBundle } from "@tessellog/core";

const ONE_ENTRY_BUNDLE = { index: 0n, width: 1, data: encodeBundle([Uint8Array.of(1)]) };

export const oneTileIntegration = ({
  hashes = new Uint8Array(32),
  bundles = [ONE_ENTRY_BUNDLE],
}: {
  readonly hashes?: Uint8Array;
  readonly bundles?: IntegrationUpdate["bundles"];
} = {}): IntegrationUpdate => ({
  fromSize: 0n,
  size: 1n,
  rootHash: new Uint8Array(32),
  tiles: [{ level: 0, index: 0n, width: 1, hashes }],
  bundles,
});
