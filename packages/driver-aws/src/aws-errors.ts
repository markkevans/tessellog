const isAwsError = (error: unknown, name: string): boolean =>
  typeof error === "object" && error !== null && "name" in error && error.name === name;

export const ignoring =
  (name: string) =>
  (error: unknown): undefined => {
    if (isAwsError(error, name)) {
      return undefined;
    }
    throw error;
  };

export const replacing =
  (name: string, replacement: () => Error) =>
  (error: unknown): never => {
    throw isAwsError(error, name) ? replacement() : error;
  };

export const losing =
  (...names: readonly string[]) =>
  (error: unknown): false => {
    if (names.some((name) => isAwsError(error, name))) {
      return false;
    }
    throw error;
  };
