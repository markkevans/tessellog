import { recordAgent, type EventRecorder } from "@tessellog/audit-trail/strands";

export type StrandsSmoke = { readonly recordAgent: typeof recordAgent; readonly session: EventRecorder };
