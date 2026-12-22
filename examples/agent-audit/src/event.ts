import { z } from "zod";
import { JsonValueSchema } from "./canonical-json.js";

export const EVENT_KINDS = ["prompt", "model_response", "tool_call", "tool_result", "decision", "human_approval"] as const;

export const SessionIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/, "use letters, digits, dot, dash or underscore");

export const AgentEventSchema = z.strictObject({
  agent: z.string().min(1),
  session: SessionIdSchema,
  sequence: z.int().nonnegative(),
  time: z.iso.datetime(),
  kind: z.enum(EVENT_KINDS),
  content: JsonValueSchema,
});

export type AgentEvent = z.infer<typeof AgentEventSchema>;
export type EventKind = AgentEvent["kind"];
