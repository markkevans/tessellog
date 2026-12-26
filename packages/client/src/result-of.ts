import { messageOf, type Result } from "@tessellog/core";

export const resultOf = <T>(promise: Promise<T>, context?: string): Promise<Result<T>> =>
  promise.then(
    (value) => ({ ok: true, value }),
    (error: unknown) => ({ ok: false, error: context === undefined ? messageOf(error) : `${context}: ${messageOf(error)}` }),
  );
