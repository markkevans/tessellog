export const EVENT_KINDS = ["prompt", "model_response", "tool_call", "tool_result", "decision", "human_approval"] as const;

export type EventKind = (typeof EVENT_KINDS)[number];
