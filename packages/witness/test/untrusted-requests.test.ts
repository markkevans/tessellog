import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createMemoryWitnessStore, createWitness } from "../src/index.js";
import { addCheckpointBody, logVerifier, ORIGIN, witnessCosigner } from "./fixtures/log.js";

const VALID = new TextEncoder().encode(await addCheckpointBody(3, { size: 5 }));

const damaged = fc
  .tuple(fc.array(fc.tuple(fc.nat(), fc.integer({ min: 0, max: 255 })), { maxLength: 6 }), fc.nat({ max: VALID.length }))
  .map(([edits, cut]) => {
    const edited = Uint8Array.from(VALID, (byte, i) => edits.find(([at]) => at % VALID.length === i)?.[1] ?? byte);
    return edited.slice(0, cut === 0 ? VALID.length : cut);
  });

describe("a witness given any request body", () => {
  it("answers with an HTTP status and never throws", async () => {
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.uint8Array({ maxLength: 600 }), damaged), async (body) => {
        const witness = createWitness({ cosigners: [witnessCosigner()], logs: [{ origin: ORIGIN, verifiers: [logVerifier()] }], store: createMemoryWitnessStore() });
        const response = await witness.handle(new Request("https://witness.example/add-checkpoint", { method: "POST", body: Uint8Array.from(body) }));
        expect(response.status).toBeGreaterThanOrEqual(200);
        expect(response.status).toBeLessThan(600);
      }),
    );
  });
});
