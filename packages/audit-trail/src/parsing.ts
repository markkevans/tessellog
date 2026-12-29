import { failure, type Result, success } from "@tessellog/core";
import type { z } from "zod";

export const describeIssues = (error: z.ZodError): string =>
  error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`).join("; ");

export const parseJson = (text: string, what: string): Result<unknown> => {
  try {
    return success(JSON.parse(text));
  } catch {
    return failure(`${what} is not JSON`);
  }
};
