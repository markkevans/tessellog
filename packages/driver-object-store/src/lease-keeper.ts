import { LeaseLostError, type Lease } from "@tessellog/appender/internal";

export type LeaseKeeper = {
  readonly renew: () => Promise<void>;
  readonly assertHeld: () => void;
  readonly release: () => Promise<void>;
};

const lostLease = (cause: unknown): Error => new Error("lost the single-writer lease", { cause });

export const startLeaseKeeper = ({
  lease,
  leaseDuration,
  clock,
  onError,
}: {
  readonly lease: Lease;
  readonly leaseDuration: number;
  readonly clock: () => number;
  readonly onError: (error: unknown) => void;
}): LeaseKeeper => {
  let lost: { readonly cause: unknown } | undefined;
  let renewedAt = clock();
  const loseLease = (cause: unknown): void => {
    lost = { cause };
    clearInterval(timer);
  };
  const renew = async (): Promise<void> => {
    await lease.renew().catch((cause: unknown) => {
      if (cause instanceof LeaseLostError) {
        loseLease(cause);
        throw lostLease(cause);
      }
      throw cause;
    });
    renewedAt = clock();
  };
  const timer = setInterval(() => {
    renew().catch((error: unknown) => {
      if (lost === undefined) {
        onError(error);
      }
    });
  }, leaseDuration / 3);
  return {
    renew,
    assertHeld: () => {
      if (lost === undefined && clock() - renewedAt >= leaseDuration) {
        loseLease(new Error(`no renewal has succeeded for ${leaseDuration} ms, so the lease may have expired`));
      }
      if (lost !== undefined) {
        throw lostLease(lost.cause);
      }
    },
    release: async () => {
      clearInterval(timer);
      await lease.release();
    },
  };
};
