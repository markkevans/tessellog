import type { Result } from "@tessellog/core";

export const valueOf = <T>(result: Result<T>, describe: (error: string) => string = (error) => error): T => {
  if (!result.ok) {
    throw new Error(describe(result.error));
  }
  return result.value;
};
