import { z } from "zod";
import { JsonValueSchema } from "./canonical-json.js";

export const SessionIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/, "use letters, digits, dot, dash or underscore");

export const AuditEventSchema = z.strictObject({
  actor: z.string().min(1),
  session: SessionIdSchema,
  sequence: z.int().nonnegative(),
  time: z.iso.datetime(),
  kind: z.string().min(1),
  content: JsonValueSchema,
});

export type AuditEvent = z.infer<typeof AuditEventSchema>;
