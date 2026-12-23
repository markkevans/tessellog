import { runCli } from "../src/index.js";

export const main = async (cwd: string): Promise<void> => {
  process.on("uncaughtException", (error) => {
    console.error(`cannot run: ${error.message}`);
    process.exit(3);
  });
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  process.once("SIGTERM", () => controller.abort());
  process.exitCode = await runCli({
    args: process.argv.slice(2),
    cwd,
    out: (line) => console.log(line),
    err: (line) => console.error(line),
    write: (bytes) => process.stdout.write(bytes),
    signal: controller.signal,
  });
};
