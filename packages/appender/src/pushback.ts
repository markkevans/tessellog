import type { AddResult } from "./batching.js";
import { PushbackError } from "./errors.js";


export type Pushback = {
  readonly guard: (add: () => Promise<AddResult>) => Promise<AddResult>;
  readonly integratedTo: (size: bigint) => void;
};

export const createPushback = ({
  maxOutstanding,
}: {
  readonly maxOutstanding: number;
}): Pushback => {
  let inFlight = 0;
  let awaitingIntegration: readonly bigint[] = [];
  let integratedSize = 0n;
  return {
    guard: async (add) => {
      if (inFlight + awaitingIntegration.length >= maxOutstanding) {
        throw new PushbackError();
      }
      inFlight += 1;
      try {
        const added = await add();
        awaitingIntegration = [...awaitingIntegration, added.index].filter((index) => index >= integratedSize);
        return added;
      } finally {
        inFlight -= 1;
      }
    },
    integratedTo: (size) => {
      integratedSize = size;
      awaitingIntegration = awaitingIntegration.filter((index) => index >= size);
    },
  };
};
