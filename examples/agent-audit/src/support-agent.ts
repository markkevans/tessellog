import type { SessionRecorder } from "./recorder.js";

export type Order = {
  readonly id: string;
  readonly status: "processing" | "delivered";
  readonly amount: number;
  readonly currency: string;
};

export type Approval = { readonly approver: string; readonly approved: boolean };

export type RefundDecision = {
  readonly orderId: string;
  readonly amount: number;
  readonly currency: string;
  readonly reason: string;
};

export type RefundOutcome =
  | { readonly refunded: true; readonly amount: number; readonly currency: string }
  | { readonly refunded: false };

const ORDER_NUMBER = /\border\s+(\d+)/i;

const declined = async (
  session: SessionRecorder,
  decision: { readonly orderId?: string },
  reply: string,
): Promise<RefundOutcome> => {
  await session.record("decision", { action: "decline", ...decision });
  await session.record("model_response", { text: reply });
  return { refunded: false };
};

export const runRefundSession = async ({
  session,
  orders,
  approve,
  customerMessage,
}: {
  readonly session: SessionRecorder;
  readonly orders: ReadonlyMap<string, Order>;
  readonly approve: (decision: RefundDecision) => Promise<Approval>;
  readonly customerMessage: string;
}): Promise<RefundOutcome> => {
  await session.record("prompt", { role: "customer", text: customerMessage });
  const orderId = ORDER_NUMBER.exec(customerMessage)?.[1];
  if (orderId === undefined) {
    await session.record("model_response", { text: "The customer did not say which order. I will ask." });
    return declined(session, {}, "Which order is this about? Please send the order number.");
  }
  await session.record("model_response", { text: `I will look up order ${orderId} before deciding.` });
  await session.record("tool_call", { tool: "lookup_order", input: { orderId } });
  const order = orders.get(orderId);
  if (order === undefined) {
    await session.record("tool_result", { tool: "lookup_order", output: { error: "no such order" } });
    return declined(session, { orderId }, `I could not find order ${orderId}. Could you check the number?`);
  }
  await session.record("tool_result", { tool: "lookup_order", output: { ...order } });
  const decision: RefundDecision = {
    orderId,
    amount: order.amount,
    currency: order.currency,
    reason: "the customer reports the delivered order arrived broken",
  };
  await session.record("decision", { action: "refund", ...decision });
  const approval = await approve(decision);
  await session.record("human_approval", { ...approval });
  if (!approval.approved) {
    await session.record("model_response", {
      text: `I'm sorry, a colleague reviewed order ${orderId} and could not approve a refund. They will contact you.`,
    });
    return { refunded: false };
  }
  await session.record("model_response", {
    text: `Your refund of ${order.amount} ${order.currency} for order ${orderId} is approved.`,
  });
  return { refunded: true, amount: order.amount, currency: order.currency };
};
