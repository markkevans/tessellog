import { describe, expect, it, vi } from "vitest";
import {
  createAppender,
  createMemoryDriver,
  PushbackError,
  type Appender,
  type AppenderOptions,
  type LogDriver,
} from "../src/index.js";
import { logSigner } from "./fixtures/keys.js";

const DEFAULT_MAX_OUTSTANDING = 4096;

const entry = (i: number): Uint8Array => new TextEncoder().encode(`entry ${i}`);

const gatedIntegration = (): { driver: LogDriver; release: () => void } => {
  const memory = createMemoryDriver();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    driver: {
      ...memory,
      writeIntegration: async (update) => {
        await gate;
        await memory.writeIntegration(update);
      },
    },
    release: () => release(),
  };
};

const withGatedAppender = async (
  { overrides, fakeTimers = false }: { readonly overrides: Partial<AppenderOptions>; readonly fakeTimers?: boolean },
  test: (appender: Appender, release: () => void) => Promise<void>,
): Promise<void> => {
  if (fakeTimers) {
    vi.useFakeTimers();
  }
  const { driver, release } = gatedIntegration();
  const appender = createAppender({ driver, signer: logSigner(), ...overrides });
  try {
    await test(appender, release);
  } finally {
    vi.useRealTimers();
    release();
    await appender.shutdown();
  }
};

const refusalOf = (adding: Promise<unknown>): Promise<unknown> =>
  adding.then(
    () => undefined,
    (error: unknown) => error,
  );

describe("pushing back when integration falls behind", () => {
  it("refuses entries beyond the configured outstanding limit", () =>
    withGatedAppender({ overrides: { batching: { maxSize: 1 }, pushback: { maxOutstanding: 2 } } }, async (appender) => {
      await appender.add(entry(0));
      await appender.add(entry(1));
      const refused = await refusalOf(appender.add(entry(2)));
      expect(refused).toBeInstanceOf(PushbackError);
      expect(refused).toEqual(new PushbackError());
    }));

  it("accepts entries again once integration catches up", () =>
    withGatedAppender(
      { overrides: { batching: { maxSize: 1 }, pushback: { maxOutstanding: 2 } } },
      async (appender, release) => {
        await appender.add(entry(0));
        await appender.add(entry(1));
        release();
        await vi.waitFor(async () => {
          expect(await appender.reader.integratedSize()).toBe(2n);
        });
        expect(await appender.add(entry(2))).toEqual({ index: 2n, isDup: false });
      },
    ));

  it("counts entries still waiting in a batch as outstanding", () =>
    withGatedAppender({ overrides: { pushback: { maxOutstanding: 2 } }, fakeTimers: true }, async (appender) => {
      void appender.add(entry(0));
      void appender.add(entry(1));
      const refused = await refusalOf(appender.add(entry(2)));
      expect(refused).toBeInstanceOf(PushbackError);
      expect(refused).toEqual(new PushbackError());
    }));

  it("allows 4096 outstanding entries by default", () =>
    withGatedAppender({ overrides: {}, fakeTimers: true }, async (appender) => {
      const accepted = Array.from({ length: DEFAULT_MAX_OUTSTANDING }, (_, i) => appender.add(entry(i)));
      await vi.advanceTimersByTimeAsync(250);
      await Promise.all(accepted);
      const refused = await refusalOf(appender.add(entry(DEFAULT_MAX_OUTSTANDING)));
      expect(refused).toBeInstanceOf(PushbackError);
      expect(refused).toEqual(new PushbackError());
    }));
});
