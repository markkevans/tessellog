import { describe, expect, it, vi } from "vitest";
import { createAppender, createMemoryDriver, type Appender, type AppenderOptions, type Publication } from "../src/index.js";
import { logSigner } from "./fixtures/keys.js";

const appenderWith = (overrides: Partial<AppenderOptions>): Appender =>
  createAppender({ driver: createMemoryDriver(), signer: logSigner(), batching: { writeAtSize: 1 }, checkpointInterval: 10, ...overrides });

describe("hearing about each published checkpoint", () => {
  it("passes each checkpoint and its size to onPublished once the checkpoint is stored", async () => {
    const heard: { readonly publication: Publication; readonly stored: Uint8Array | undefined }[] = [];
    const driver = createMemoryDriver();
    const appender = appenderWith({
      driver,
      onPublished: (publication) => {
        void driver.readCheckpoint().then((stored) => heard.push({ publication, stored }));
      },
    });
    try {
      const { index } = await appender.add(new TextEncoder().encode("a"));
      await appender.awaitPublication(index);
      await vi.waitFor(() => expect(heard.map(({ publication }) => publication.size)).toContain(1n));
      const [first] = heard.filter(({ publication }) => publication.size === 1n);
      expect(first?.publication.checkpoint).toEqual(first?.stored);
    } finally {
      await appender.shutdown();
    }
  });

  it("reports an onPublished that throws through onError, and keeps publishing", async () => {
    const errors: unknown[] = [];
    const appender = appenderWith({
      onPublished: () => {
        throw new Error("listener broke");
      },
      onError: (error) => errors.push(error),
    });
    try {
      const first = await appender.add(new TextEncoder().encode("a"));
      await appender.awaitPublication(first.index);
      const second = await appender.add(new TextEncoder().encode("b"));
      await appender.awaitPublication(second.index);
      expect(errors).toContainEqual(new Error("listener broke"));
    } finally {
      await appender.shutdown();
    }
  });
});
