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
  const awaitingIntegration = new Set<bigint>();
  return {
    guard: async (add) => {
      if (inFlight + awaitingIntegration.size >= maxOutstanding) {
        throw new PushbackError();
      }
      inFlight += 1;
      try {
        const added = await add();
        awaitingIntegration.add(added.index);
        return added;
      } finally {
        inFlight -= 1;
      }
    },
    integratedTo: (size) => {
      awaitingIntegration.forEach((index) => {
        if (index < size) {
          awaitingIntegration.delete(index);
        }
      });
    },
  };
};
