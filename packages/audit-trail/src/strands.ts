import { MessageAddedEvent, ModelMessageEvent, type Agent, type ContentBlock, type Message } from "@strands-agents/sdk";
import { JsonValueSchema, type JsonValue } from "./canonical-json.js";
import type { SessionRecorder } from "./recorder.js";

export type EventRecorder = Pick<SessionRecorder, "record">;

const asJson = (value: unknown): JsonValue => JsonValueSchema.parse(JSON.parse(JSON.stringify(value)));

const recordBlock = async (session: EventRecorder, role: string, block: ContentBlock): Promise<void> => {
  switch (block.type) {
    case "textBlock":
      await session.record(role === "user" ? "prompt" : "model_response", { text: block.text });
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

const recordMessage = (session: EventRecorder) => async (message: Message): Promise<void> =>
  message.content.reduce(async (previous, block) => {
    await previous;
    await recordBlock(session, message.role, block);
  }, Promise.resolve());

export const recordAgent = ({ agent, session }: { readonly agent: Agent; readonly session: EventRecorder }): void => {
  const record = recordMessage(session);
  agent.addHook(ModelMessageEvent, async ({ message }) => record(message));
  agent.addHook(MessageAddedEvent, async ({ message }) => (message.role === "user" ? record(message) : undefined));
};
