import { messageOf } from "@tessellog/core/internal";
import { append } from "./append.js";
import { audit } from "./audit.js";
import { contextFor, type Command } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";
import { keygen } from "./keygen.js";
import { monitor } from "./monitor.js";
import { proof } from "./proof.js";
import { release } from "./release.js";
import { serve } from "./serve.js";
import { verify } from "./verify.js";
import { fsck } from "./fsck.js";
import { witness } from "./witness.js";
import { mirror } from "./mirror.js";

export type CliOptions = {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
  readonly write: (bytes: Uint8Array) => void;
  readonly signal: AbortSignal;
};

const COMMANDS: readonly Command[] = [keygen, append, serve, witness, mirror, monitor, verify, fsck, proof, audit, release];

const OVERVIEW = [
  "usage: tessellog <command> [options]",
  "",
  "Commands:",
  ...COMMANDS.map(({ name, summary }) => `  ${name.padEnd(9)} ${summary}`),
  "",
  'Run "tessellog <command> --help" for its options. Exit codes: 0 all is well,',
  "1 something is proven wrong, 2 a proof doesn't meet the witness policy,",
  "3 the command could not run.",
].join("\n");

const HELP = new Set(["--help", "-h"]);

const beforeOptionsEnd = (args: readonly string[]): readonly string[] => {
  const end = args.indexOf("--");
  return end === -1 ? args : args.slice(0, end);
};

export const runCli = async (options: CliOptions): Promise<number> => {
  const [name, ...rest] = options.args;
  if (name === undefined) {
    options.err(OVERVIEW);
    return EXIT_CODES.cannotRun;
  }
  if (HELP.has(name)) {
    options.out(OVERVIEW);
    return EXIT_CODES.ok;
  }
  const command = COMMANDS.find((candidate) => candidate.name === name);
  if (command === undefined) {
    options.err(`unknown command: ${name}`);
    options.err(OVERVIEW);
    return EXIT_CODES.cannotRun;
  }
  if (beforeOptionsEnd(rest).some((arg) => HELP.has(arg))) {
    options.out(command.usage);
    return EXIT_CODES.ok;
  }
  return command.run(rest, contextFor(options)).catch((error: unknown) => {
    options.err(`cannot run: ${messageOf(error)}`);
    return EXIT_CODES.cannotRun;
  });
};
