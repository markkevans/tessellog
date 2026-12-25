import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { JsonValue } from "@tessellog/audit-trail";

export type ScriptedBlock =
  | { readonly thinking: string }
  | { readonly text: string }
  | { readonly toolUse: { readonly id: string; readonly name: string; readonly input: JsonValue } };

export type ScriptedTurn = {
  readonly blocks: readonly ScriptedBlock[];
  readonly stopReason: "end_turn" | "tool_use";
};

export type CapturedRequest = {
  readonly body: Record<string, unknown>;
  readonly betas: readonly string[];
  readonly tools: readonly string[];
};

export type ScriptedClaude = {
  readonly client: Anthropic;
  readonly requests: () => readonly CapturedRequest[];
};

export const REFUND_CONVERSATION: readonly ScriptedTurn[] = [
  {
    blocks: [
      { thinking: "" },
      { text: "I'm sorry your order arrived broken. Let me look it up." },
      { toolUse: { id: "toolu_lookup", name: "lookup_order", input: { orderId: "1042" } } },
    ],
    stopReason: "tool_use",
  },
  {
    blocks: [
      { text: "Order 1042 was delivered and cost 49.99 EUR. I'll request a full refund." },
      { toolUse: { id: "toolu_refund", name: "issue_refund", input: { orderId: "1042", amount: 49.99, currency: "EUR" } } },
    ],
    stopReason: "tool_use",
  },
  {
    blocks: [{ text: "Your refund of 49.99 EUR for order 1042 has been issued." }],
    stopReason: "end_turn",
  },
];

const sse = (type: string, data: Record<string, unknown>): string => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;

const blockEvents = (block: ScriptedBlock, index: number): readonly string[] => {
  if ("thinking" in block) {
    return [
      sse("content_block_start", { index, content_block: { type: "thinking", thinking: "", signature: "" } }),
      sse("content_block_delta", { index, delta: { type: "thinking_delta", thinking: block.thinking } }),
      sse("content_block_delta", { index, delta: { type: "signature_delta", signature: "scripted" } }),
      sse("content_block_stop", { index }),
    ];
  }
  return "text" in block
    ? [
        sse("content_block_start", { index, content_block: { type: "text", text: "" } }),
        sse("content_block_delta", { index, delta: { type: "text_delta", text: block.text } }),
        sse("content_block_stop", { index }),
      ]
    : [
        sse("content_block_start", {
          index,
          content_block: { type: "tool_use", id: block.toolUse.id, name: block.toolUse.name, input: {} },
        }),
        sse("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.toolUse.input) } }),
        sse("content_block_stop", { index }),
      ];
};

const streamOf = (turn: ScriptedTurn, model: unknown, number: number): string =>
  [
    sse("message_start", {
      message: {
        id: `msg_scripted_${number}`,
        type: "message",
        role: "assistant",
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 0, output_tokens: 0 },
      },
    }),
    ...turn.blocks.flatMap(blockEvents),
    sse("message_delta", { delta: { stop_reason: turn.stopReason, stop_sequence: null }, usage: { output_tokens: 0 } }),
    sse("message_stop", {}),
  ].join("");

const RequestBody = z.looseObject({ tools: z.array(z.looseObject({ name: z.string() })) });

export const scriptedClaude = (turns: readonly ScriptedTurn[]): ScriptedClaude => {
  let requests: readonly CapturedRequest[] = [];
  const respond: typeof fetch = async (_, init) => {
    const body = RequestBody.parse(JSON.parse(await new Response(init?.body).text()));
    const betas = String(new Headers(init?.headers).get("anthropic-beta")).split(",");
    requests = [...requests, { body, betas, tools: body.tools.map(({ name }) => name) }];
    const turn = turns[requests.length - 1];
    if (turn === undefined) {
      return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "the script has ended" } }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(streamOf(turn, body["model"], requests.length), { headers: { "content-type": "text/event-stream" } });
  };
  return {
    client: new Anthropic({ apiKey: "scripted", fetch: respond, maxRetries: 0 }),
    requests: () => requests,
  };
};
