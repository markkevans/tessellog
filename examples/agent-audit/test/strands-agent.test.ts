import { describe, expect, it } from "vitest";
import {
  claudeIsConfigured,
  createSupportAgent,
  REFUND_CONVERSATION,
  scriptedClaude,
  SUPPORT_MODEL_ID,
  type EventRecorder,
  type Order,
  type ScriptedTurn,
} from "../src/index.js";
import type { JsonValue } from "@tessellog/audit-trail";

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

const ORDERS: ReadonlyMap<string, Order> = new Map([
  ["1042", { id: "1042", status: "delivered", amount: 49.99, currency: "EUR" }],
]);

const CUSTOMER_MESSAGE = "Order 1042 arrived broken. Can I get a refund?";

const run = async ({
  turns = REFUND_CONVERSATION,
  approved = true,
}: { readonly turns?: readonly ScriptedTurn[]; readonly approved?: boolean } = {}) => {
  const claude = scriptedClaude(turns);
  const { session, recorded } = recording();
  const support = createSupportAgent({
    client: claude.client,
    session,
    orders: ORDERS,
    approve: async () => ({ approver: "ops-lead@shop.example", approved }),
  });
  await support.handle(CUSTOMER_MESSAGE);
  return { recorded: recorded(), requests: claude.requests(), refunds: support.refunds() };
};

describe("a Strands agent backed by Claude, recorded as it works", () => {
  it("records every step of a refund in order: prompt, responses, tool calls, approval and results", async () => {
    const { recorded, refunds } = await run();
    expect(recorded.map(({ kind }) => kind)).toEqual([
      "prompt",
      "model_response",
      "tool_call",
      "tool_result",
      "model_response",
      "tool_call",
      "human_approval",
      "tool_result",
      "model_response",
    ]);
    expect(recorded[0]?.content).toEqual({ role: "customer", text: CUSTOMER_MESSAGE });
    expect(recorded[2]?.content).toEqual({ toolUseId: "toolu_lookup", tool: "lookup_order", input: { orderId: "1042" } });
    expect(recorded[3]?.content).toEqual({
      toolUseId: "toolu_lookup",
      status: "success",
      output: [{ json: { id: "1042", status: "delivered", amount: 49.99, currency: "EUR" } }],
    });
    expect(recorded[6]?.content).toEqual({
      toolUseId: "toolu_refund",
      approver: "ops-lead@shop.example",
      approved: true,
    });
    expect(refunds).toEqual([{ orderId: "1042", amount: 49.99, currency: "EUR" }]);
  });

  it("issues no refund, and records the refusal, when the person declines", async () => {
    const { recorded, refunds } = await run({ approved: false });
    expect(refunds).toEqual([]);
    expect(recorded.find(({ kind }) => kind === "human_approval")?.content).toEqual({
      toolUseId: "toolu_refund",
      approver: "ops-lead@shop.example",
      approved: false,
    });
    expect(recorded.filter(({ kind }) => kind === "tool_result").at(-1)?.content).toEqual({
      toolUseId: "toolu_refund",
      status: "error",
      output: [{ text: "a person declined this refund" }],
    });
  });

  it("reports an order it cannot find to Claude as a failed lookup, and skips empty text", async () => {
    const turns: readonly ScriptedTurn[] = [
      {
        blocks: [{ text: "" }, { toolUse: { id: "toolu_lookup", name: "lookup_order", input: { orderId: "7" } } }],
        stopReason: "tool_use",
      },
      { blocks: [{ text: "I could not find order 7." }], stopReason: "end_turn" },
    ];
    const { recorded } = await run({ turns });
    expect(recorded.find(({ kind }) => kind === "tool_result")?.content).toEqual({
      toolUseId: "toolu_lookup",
      status: "error",
      output: [{ text: "Error: no order 7" }],
    });
    expect(recorded.map(({ kind }) => kind)).toEqual(["prompt", "tool_call", "tool_result", "model_response"]);
  });

  it("fails loudly when the conversation runs past its script", async () => {
    const turns: readonly ScriptedTurn[] = [
      { blocks: [{ toolUse: { id: "toolu_lookup", name: "lookup_order", input: { orderId: "1042" } } }], stopReason: "tool_use" },
    ];
    await expect(run({ turns })).rejects.toThrow(/the script has ended/);
  });

  it("asks Claude Sonnet 5.5 at medium effort, with server-side refusal fallbacks", async () => {
    const { requests } = await run();
    const [first] = requests;
    expect(first?.body).toEqual(
      expect.objectContaining({
        model: SUPPORT_MODEL_ID,
        output_config: { effort: "medium" },
        fallbacks: "default",
        stream: true,
      }),
    );
    expect(first?.betas).toContain("server-side-fallback-2026-07-01");
    expect(first?.tools).toEqual(["lookup_order", "issue_refund"]);
    expect(SUPPORT_MODEL_ID).toBe("claude-sonnet-5-5");
  });
});

describe("deciding whether to call Claude for real", () => {
  it.each([
    [{ ANTHROPIC_API_KEY: "sk-ant-example" }, true],
    [{ ANTHROPIC_AUTH_TOKEN: "token" }, true],
    [{ ANTHROPIC_API_KEY: "" }, false],
    [{}, false],
  ])("treats %j as configured: %s", (env, configured) => {
    expect(claudeIsConfigured(env)).toBe(configured);
  });
});
