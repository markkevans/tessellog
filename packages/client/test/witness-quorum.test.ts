import { describe, expect, it } from "vitest";
import { clientFor } from "./fixtures/client.js";
import { WITNESS_COSIGNER_VKEY } from "./fixtures/keys.js";
import { entriesFor, servedLog } from "./fixtures/served-log.js";
import { policy, witnessedByW1 } from "./fixtures/witnessed-log.js";

const W2_VKEY = "x1.example/w+404eb6e7+BI7UVG0PQqXiEvOtLy09HbMUsqo7VtvTPnfoEgtBSviu";



describe("requiring a witness quorum", () => {
  it("opens a checkpoint whose cosignatures satisfy the policy", async () => {
    const { files } = await witnessedByW1();
    const opened = await clientFor(files, { witnessPolicy: policy(`witness W1 ${WITNESS_COSIGNER_VKEY}\nquorum W1`) }).latestCheckpoint();
    expect(opened.ok && opened.value.checkpoint.size).toBe(5n);
  });

  it("refuses a checkpoint the policy's witnesses did not cosign", async () => {
    const { files } = await servedLog(entriesFor(5));
    expect(
      await clientFor(files, { witnessPolicy: policy(`witness W1 ${WITNESS_COSIGNER_VKEY}\nquorum W1`) }).latestCheckpoint(),
    ).toEqual({ ok: false, error: "checkpoint does not satisfy the witness policy: cosigned by no witnesses" });
  });

  it("does not count cosignatures from witnesses outside the policy", async () => {
    const { files } = await witnessedByW1();
    expect(
      await clientFor(files, { witnessPolicy: policy(`witness W2 ${W2_VKEY}\nquorum W2`) }).latestCheckpoint(),
    ).toEqual({ ok: false, error: "checkpoint does not satisfy the witness policy: cosigned by no witnesses" });
  });

  it("accepts an unwitnessed checkpoint under quorum none", async () => {
    const { files } = await servedLog(entriesFor(5));
    const opened = await clientFor(files, { witnessPolicy: policy("quorum none") }).latestCheckpoint();
    expect(opened.ok && opened.value.checkpoint.size).toBe(5n);
  });

  it("names the witnesses that did cosign when the quorum is still short", async () => {
    const { files } = await witnessedByW1();
    const both = policy(`witness W1 ${WITNESS_COSIGNER_VKEY}\nwitness W2 ${W2_VKEY}\ngroup both all W1 W2\nquorum both`);
    expect(await clientFor(files, { witnessPolicy: both }).latestCheckpoint()).toEqual({
      ok: false,
      error: "checkpoint does not satisfy the witness policy: cosigned by WitnessOne",
    });
  });
});
