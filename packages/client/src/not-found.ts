export const hasCode = (error: unknown, code: string): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === code;

export const isNotFound = (error: unknown): boolean => hasCode(error, "ENOENT");
