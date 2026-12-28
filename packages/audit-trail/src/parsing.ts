import type { Result } from "@tessellog/core";
import type { z } from "zod";

export const describeIssues = (error: z.ZodError): string =>
  error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`).join("; ");

export const parseJson = (text: string, what: string): Result<unknown> => {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, error: `${what} is not JSON` };
  }
};
