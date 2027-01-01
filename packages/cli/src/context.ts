import { messageOf } from "@tessellog/core/internal";
import { resolve } from "node:path";
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { EXIT_CODES } from "./exit-codes.js";
import { CANONICAL_DECIMAL } from "./numbers.js";
import type { CliOptions } from "./run.js";

export type Context = CliOptions & {
  readonly path: (file: string) => string;
};

export type Command = {
  readonly name: string;
  readonly summary: string;
  readonly usage: string;
  readonly run: (args: readonly string[], context: Context) => Promise<number>;
};

export const contextFor = (options: CliOptions): Context => ({
  ...options,
  path: (file) => resolve(options.cwd, file),
});

export const parse = <T extends ParseArgsOptionsConfig>(args: readonly string[], options: T) =>
  parseArgs({ args: [...args], options, allowPositionals: true, strict: true });

export const usageError = (command: Command, context: Context): number => {
  context.err(command.usage);
  return EXIT_CODES.cannotRun;
};

export const releasing = async <T>(release: () => Promise<void>, use: () => Promise<T>): Promise<T> => {
  try {
    return await use();
  } finally {
    await release();
  }
};

export const untilStopped = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    signal.addEventListener("abort", () => resolve(), { once: true });
  });

const checkedWhole = (option: string, value: string): string => {
  if (!CANONICAL_DECIMAL.test(value)) {
    throw new Error(`${option} must be a whole number, not ${value}`);
  }
  return value;
};

const LONGEST_TIMER = 2_147_483_647;

export const wholeNumber = (option: string, value: string): number => {
  const number = Number(checkedWhole(option, value));
  if (number > LONGEST_TIMER) {
    throw new Error(`${option} must be at most ${LONGEST_TIMER}, not ${value}`);
  }
  return number;
};

export const position = (option: string, value: string): bigint => BigInt(checkedWhole(option, value));

export const reportErrors =
  (context: Context) =>
  (error: unknown): void => {
    context.err(`error: ${messageOf(error)}`);
  };
