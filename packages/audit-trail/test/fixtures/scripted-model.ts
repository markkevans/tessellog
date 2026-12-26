import { Model, type BaseModelConfig, type Message, type ModelStreamEvent } from "@strands-agents/sdk";

export type ScriptedBlock = { readonly text: string } | { readonly toolUse: { readonly id: string; readonly name: string; readonly input: unknown } };

export type ScriptedTurn = { readonly blocks: readonly ScriptedBlock[]; readonly stopReason: "end_turn" | "tool_use" };

const blockEvents = (block: ScriptedBlock): readonly ModelStreamEvent[] =>
  "text" in block
    ? [
        { type: "modelContentBlockStartEvent" },
        { type: "modelContentBlockDeltaEvent", delta: { type: "textDelta", text: block.text } },
        { type: "modelContentBlockStopEvent" },
      ]
    : [
        { type: "modelContentBlockStartEvent", start: { type: "toolUseStart", name: block.toolUse.name, toolUseId: block.toolUse.id } },
        { type: "modelContentBlockDeltaEvent", delta: { type: "toolUseInputDelta", input: JSON.stringify(block.toolUse.input) } },
        { type: "modelContentBlockStopEvent" },
      ];

export class ScriptedModel extends Model {
  private config: BaseModelConfig = { modelId: "scripted" };
  private turn = 0;

  constructor(private readonly turns: readonly ScriptedTurn[]) {
    super();
  }

  updateConfig(modelConfig: BaseModelConfig): void {
    this.config = { ...this.config, ...modelConfig };
  }

  getConfig(): BaseModelConfig {
    return this.config;
  }

  async *stream(_messages: Message[]): AsyncIterable<ModelStreamEvent> {
    const next = this.turns[this.turn];
    if (next === undefined) {
      throw new Error("the script has ended");
    }
    this.turn += 1;
    yield { type: "modelMessageStartEvent", role: "assistant" };
    yield* next.blocks.flatMap(blockEvents);
    yield { type: "modelMessageStopEvent", stopReason: next.stopReason === "tool_use" ? "toolUse" : "endTurn" };
  }
}
