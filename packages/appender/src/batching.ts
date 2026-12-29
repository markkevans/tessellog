export type AddResult = {
  readonly index: bigint;
  readonly isDup: boolean;
};

type BatchingSettings = {
  readonly writeAtSize: number;
  readonly writeAtAge: number;
};

type Pending = {
  readonly entry: Uint8Array;
  readonly arrived: number;
  readonly resolve: (result: AddResult) => void;
  readonly reject: (error: unknown) => void;
};

export type Batcher = {
  readonly add: (entry: Uint8Array) => Promise<AddResult>;
  readonly drain: () => Promise<void>;
};

export const createBatcher = ({
  writeAtSize,
  writeAtAge,
  sequence,
}: BatchingSettings & {
  readonly sequence: (entries: readonly Uint8Array[]) => Promise<bigint>;
}): Batcher => {
  const waiting: Pending[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writing: Promise<void> | undefined;

  const write = async (batch: readonly Pending[]): Promise<void> => {
    try {
      const firstIndex = await sequence(batch.map(({ entry }) => entry));
      batch.forEach(({ resolve }, i) => resolve({ index: firstIndex + BigInt(i), isDup: false }));
    } catch (error) {
      batch.forEach(({ reject }) => reject(error));
    }
  };

  const start = (): void => {
    clearTimeout(timer);
    timer = undefined;
    writing = write(waiting.splice(0)).then(() => {
      writing = undefined;
      schedule();
    });
  };

  const schedule = (): void => {
    const [oldest] = waiting;
    if (writing !== undefined || oldest === undefined) {
      return;
    }
    if (waiting.length >= writeAtSize) {
      start();
      return;
    }
    timer ??= setTimeout(start, Math.max(0, oldest.arrived + writeAtAge - Date.now()));
  };

  const drain = async (): Promise<void> => {
    if (writing !== undefined) {
      await writing;
      return drain();
    }
    if (waiting.length === 0) {
      return;
    }
    start();
    return drain();
  };

  return {
    add: (entry) =>
      new Promise<AddResult>((resolve, reject) => {
        waiting.push({ entry, arrived: Date.now(), resolve, reject });
        schedule();
      }),
    drain,
  };
};
