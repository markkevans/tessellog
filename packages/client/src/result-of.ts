import { failure, type Result } from "@tessellog/core";
import { messageOf } from "@tessellog/core/internal";

export const resultOf = <T>(promise: Promise<T>, context?: string): Promise<Result<T>> =>
  promise.then(
    (value) => ({ ok: true, value }),
    (error: unknown) => (failure(context === undefined ? messageOf(error) : `${context}: ${messageOf(error)}`)),
  );
