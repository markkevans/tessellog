import { describe, expect, it } from "vitest";
import { runRefundSession, type EventKind, type JsonValue, type Order, type SessionRecorder } from "../src/index.js";

type Recorded = { readonly kind: EventKind; readonly content: JsonValue };

const recording = (): { readonly session: SessionRecorder; readonly recorded: () => readonly Recorded[] } => {
  let recorded: readonly Recorded[] = [];
  return {
    session: {
      record: async (kind, content) => {
        recorded = [...recorded, { kind, content }];
        return { sequence: recorded.length - 1, index: BigInt(recorded.length - 1) };
      },
    },
    recorded: () => recorded,
  };
};

const ORDERS: ReadonlyMap<string, Order> = new Map([
  ["1042", { id: "1042", status: "delivered", amount: 49.99, currency: "EUR" }],
]);

const approving = (approved: boolean) => async () => ({ approver: "ops-lead@shop.example", approved });

describe("the scripted support agent", () => {
  it("refunds an order once a person approves, recording every step", async () => {
    const { session, recorded } = recording();
    const outcome = await runRefundSession({
      session,
      orders: ORDERS,
      approve: approving(true),
      customerMessage: "Order 1042 arrived broken. Can I get a refund?",
    });
    expect(outcome).toEqual({ refunded: true, amount: 49.99, currency: "EUR" });
    expect(recorded().map(({ kind }) => kind)).toEqual([
      "prompt",
      "model_response",
      "tool_call",
      "tool_result",
      "decision",
      "human_approval",
      "model_response",
    ]);
    expect(recorded()[4]?.content).toEqual({
      action: "refund",
      orderId: "1042",
      amount: 49.99,
      currency: "EUR",
      reason: "the customer reports the delivered order arrived broken",
    });
  });

  it("does not refund when the person declines", async () => {
    const { session, recorded } = recording();
    const outcome = await runRefundSession({
      session,
      orders: ORDERS,
      approve: approving(false),
      customerMessage: "Order 1042 arrived broken. Can I get a refund?",
    });
    expect(outcome).toEqual({ refunded: false });
    expect(recorded().at(-1)?.content).toEqual({
      text: "I'm sorry, a colleague reviewed order 1042 and could not approve a refund. They will contact you.",
    });
  });

  it.each([
    ["an order it cannot find", "Order 7 never came.", { orderId: "7" }, "I could not find order 7. Could you check the number?"],
    ["a message without an order number", "Hello?", {}, "Which order is this about? Please send the order number."],
  ])("declines %s without asking a person", async (_, customerMessage, input, reply) => {
    const { session, recorded } = recording();
    const outcome = await runRefundSession({ session, orders: ORDERS, approve: approving(true), customerMessage });
    expect(outcome).toEqual({ refunded: false });
    expect(recorded().map(({ kind }) => kind)).not.toContain("human_approval");
    expect(recorded().find(({ kind }) => kind === "decision")?.content).toEqual({ action: "decline", ...input });
    expect(recorded().at(-1)?.content).toEqual({ text: reply });
  });
});
