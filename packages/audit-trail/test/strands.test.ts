import { Agent, tool } from "@strands-agents/sdk";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { JsonValue } from "../src/index.js";
import { recordAgent, type EventRecorder } from "../src/strands.js";
import { ScriptedModel, type ScriptedTurn } from "./fixtures/scripted-model.js";

type Recorded = { readonly kind: string; readonly content: JsonValue };

const recording = (): { readonly session: EventRecorder; readonly recorded: () => readonly Recorded[] } => {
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

const LOOKUP_THEN_ANSWER: readonly ScriptedTurn[] = [
  {
    blocks: [{ text: "Let me check." }, { toolUse: { id: "toolu_1", name: "lookup_order", input: { orderId: "1042" } } }],
    stopReason: "tool_use",
  },
  { blocks: [{ text: "Order 1042 was delivered." }], stopReason: "end_turn" },
];

const agentWith = (turns: readonly ScriptedTurn[]) =>
  new Agent({
    model: new ScriptedModel(turns),
    tools: [
      tool({
        name: "lookup_order",
        description: "Look up an order.",
        inputSchema: z.object({ orderId: z.string() }),
        callback: ({ orderId }) => {
          if (orderId !== "1042") {
            throw new Error(`no order ${orderId}`);
          }
          return { id: orderId, status: "delivered" };
        },
      }),
    ],
    printer: false,
  });

describe("recording a Strands agent into an audit trail", () => {
  it("records the prompt, each reply, each tool call and each result, in order", async () => {
    const agent = agentWith(LOOKUP_THEN_ANSWER);
    const { session, recorded } = recording();
    recordAgent({ agent, session });
    await agent.invoke("Where is order 1042?");
    expect(recorded()).toEqual([
      { kind: "prompt", content: { text: "Where is order 1042?" } },
      { kind: "model_response", content: { text: "Let me check." } },
      { kind: "tool_call", content: { toolUseId: "toolu_1", tool: "lookup_order", input: { orderId: "1042" } } },
      { kind: "tool_result", content: { toolUseId: "toolu_1", status: "success", output: [{ json: { id: "1042", status: "delivered" } }] } },
      { kind: "model_response", content: { text: "Order 1042 was delivered." } },
    ]);
  });

  it("records a failed tool call as an error result, and skips empty text", async () => {
    const agent = agentWith([
      { blocks: [{ text: "" }, { toolUse: { id: "toolu_1", name: "lookup_order", input: { orderId: "7" } } }], stopReason: "tool_use" },
      { blocks: [{ text: "I could not find it." }], stopReason: "end_turn" },
    ]);
    const { session, recorded } = recording();
    recordAgent({ agent, session });
    await agent.invoke("Where is order 7?");
    expect(recorded().map(({ kind }) => kind)).toEqual(["prompt", "tool_call", "tool_result", "model_response"]);
    expect(recorded()[2]?.content).toEqual({ toolUseId: "toolu_1", status: "error", output: [{ text: "Error: no order 7" }] });
  });
});
