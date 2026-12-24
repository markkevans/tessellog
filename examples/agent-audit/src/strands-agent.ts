import type Anthropic from "@anthropic-ai/sdk";
import { Agent, BeforeToolCallEvent, MessageAddedEvent, ModelMessageEvent, tool, type ContentBlock, type Message } from "@strands-agents/sdk";
import { AnthropicModel } from "@strands-agents/sdk/models/anthropic";
import { z } from "zod";
import { JsonValueSchema, type JsonValue, type SessionRecorder } from "@tessellog/audit-trail";

export type EventRecorder = Pick<SessionRecorder, "record">;

export const SUPPORT_MODEL_ID = "claude-sonnet-5-5";

export type Order = {
  readonly id: string;
  readonly status: "processing" | "delivered";
  readonly amount: number;
  readonly currency: string;
};

export type Approval = { readonly approver: string; readonly approved: boolean };

const SYSTEM_PROMPT = `You are a customer support agent for an online shop.
Look up an order with lookup_order before deciding anything about it.
If a delivered order arrived broken, refund it in full with issue_refund; a person approves each refund before it is issued.
Keep replies to the customer short and friendly.`;

export type Refund = { readonly orderId: string; readonly amount: number; readonly currency: string };

export type SupportAgent = {
  readonly handle: (customerMessage: string) => Promise<void>;
  readonly refunds: () => readonly Refund[];
};

const asJson = (value: unknown): JsonValue => JsonValueSchema.parse(JSON.parse(JSON.stringify(value)));

const recordBlock = async (session: EventRecorder, role: string, block: ContentBlock): Promise<void> => {
  switch (block.type) {
    case "textBlock":
      await session.record(
        role === "user" ? "prompt" : "model_response",
        role === "user" ? { role: "customer", text: block.text } : { text: block.text },
      );
      return;
    case "toolUseBlock":
      await session.record("tool_call", { toolUseId: block.toolUseId, tool: block.name, input: asJson(block.input) });
      return;
    case "toolResultBlock":
      await session.record("tool_result", {
        toolUseId: block.toolUseId,
        status: block.status,
        output: asJson(block.content.map((content) => content.toJSON())),
      });
      return;
    default:
      return;
  }
};

export const claudeIsConfigured = (env: Readonly<Record<string, string | undefined>>): boolean =>
  Boolean(env["ANTHROPIC_API_KEY"]) || Boolean(env["ANTHROPIC_AUTH_TOKEN"]);

export const createSupportAgent = ({
  client,
  session,
  orders,
  approve,
}: {
  readonly client: Anthropic;
  readonly session: EventRecorder;
  readonly orders: ReadonlyMap<string, Order>;
  readonly approve: (refund: Refund) => Promise<Approval>;
}): SupportAgent => {
  let refunds: readonly Refund[] = [];
  const RefundSchema = z.object({ orderId: z.string(), amount: z.number(), currency: z.string() });

  const lookupOrder = tool({
    name: "lookup_order",
    description: "Look up an order by its number. Returns its status, amount and currency.",
    inputSchema: z.object({ orderId: z.string().describe("The order number, such as 1042") }),
    callback: ({ orderId }) => {
      const order = orders.get(orderId);
      if (order === undefined) {
        throw new Error(`no order ${orderId}`);
      }
      return { ...order };
    },
  });

  const issueRefund = tool({
    name: "issue_refund",
    description: "Refund an order. A person must approve the refund before it is issued.",
    inputSchema: RefundSchema,
    callback: (refund) => {
      refunds = [...refunds, refund];
      return { refunded: true, ...refund };
    },
  });

  const agent = new Agent({
    model: new AnthropicModel({
      client,
      modelId: SUPPORT_MODEL_ID,
      maxTokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      params: { output_config: { effort: "medium" }, fallbacks: "default" },
    }),
    tools: [lookupOrder, issueRefund],
    systemPrompt: SYSTEM_PROMPT,
    printer: false,
  });

  const recordMessage = async (message: Message): Promise<void> => {
    await message.content.reduce(
      async (previous, block) => {
        await previous;
        await recordBlock(session, message.role, block);
      },
      Promise.resolve(),
    );
  };

  agent.addHook(ModelMessageEvent, async ({ message }) => recordMessage(message));
  agent.addHook(MessageAddedEvent, async ({ message }) => (message.role === "user" ? recordMessage(message) : undefined));

  agent.addHook(BeforeToolCallEvent, async (event) => {
    if (event.toolUse.name !== "issue_refund") {
      return;
    }
    const approval = await approve(RefundSchema.parse(event.toolUse.input));
    await session.record("human_approval", { toolUseId: event.toolUse.toolUseId, ...approval });
    if (!approval.approved) {
      event.cancel = "a person declined this refund";
    }
  });

  return {
    handle: async (customerMessage) => {
      await agent.invoke(customerMessage);
    },
    refunds: () => refunds,
  };
};
